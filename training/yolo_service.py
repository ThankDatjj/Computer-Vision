"""HTTP inference service for YOLOv8 product-defect detection."""

import os
import threading
from io import BytesIO
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

if __package__:
    from .defect_scoring import ANGLES, score_defects
else:
    from defect_scoring import ANGLES, score_defects


ROOT = Path(__file__).resolve().parents[1]
PRIMARY_MODEL_PATH = ROOT / "training/runs/detect/condition/weights/best.pt"
FALLBACK_MODEL_PATH = ROOT / "training/weights.pt"
DEFECT_CLASSES = {
    "scratch_small": "vết xước nhỏ",
    "scratch_large": "vết xước lớn",
    "dent": "vết cấn hoặc móp",
    "crack": "vết nứt hoặc vỡ",
    "peeling": "vết bong tróc",
}
CONFIDENCE_THRESHOLD = float(os.getenv("YOLO_CONFIDENCE_THRESHOLD", "0.45"))
PHONE_CONFIDENCE_THRESHOLD = float(os.getenv("YOLO_PHONE_CONFIDENCE_THRESHOLD", "0.22"))
KEYBOARD_CONFIDENCE_THRESHOLD = float(os.getenv("YOLO_KEYBOARD_CONFIDENCE_THRESHOLD", "0.65"))
BORDER_MARGIN_RATIO = float(os.getenv("YOLO_BORDER_MARGIN_RATIO", "0.035"))
ENABLE_BG_ISOLATION = os.getenv("ENABLE_BG_ISOLATION", "true").lower() in ("true", "1", "yes")

app = FastAPI(title="UniMart YOLOv8 Condition Service")
_model = None
_model_lock = threading.Lock()
_inference_lock = threading.Lock()


def get_category_profile(category_str: str | None = None, product_name: str | None = None) -> dict:
    """Xác định cấu hình thẩm định và ngưỡng khắt khe riêng biệt cho từng danh mục sản phẩm."""
    raw = f"{category_str or ''} {product_name or ''}".lower()

    # 1. Điện thoại / Máy tính bảng (mặt kính bóng, cần nhạy cao với vết nứt chân tóc)
    if any(kw in raw for kw in (
        "thoại", "phone", "smartphone", "di động", "mobile",
        "iphone", "samsung", "oppo", "xiaomi", "redmi", "vivo", "realme",
        "ipad", "tablet", "máy tính bảng"
    )):
        return {
            "profile_name": "smartphone",
            "default_conf": float(os.getenv("YOLO_PHONE_CONFIDENCE_THRESHOLD", "0.25")),
            "front_conf": float(os.getenv("YOLO_PHONE_FRONT_CONF", "0.22")),
            "max_box_area": 0.35,  # Cho phép mạng nhện vỡ màn hình lớn
            "max_aspect_ratio": 45.0,  # Cho phép vết cào xước mảnh dài
            "min_overlap_pct": 35.0,
            "enable_crack_detector": True,
            "enhance_contrast": True,
            "roi_finder": "phone",
        }

    # 2. Bàn phím cơ / Gaming Gear có nhiều rãnh phím & chữ in (High Texture)
    if any(kw in raw for kw in (
        "bàn phím", "keyboard", "keycap", "phím cơ",
        "leobog", "aula", "keychron", "akko", "rk", "filco", "corsair k"
    )):
        return {
            "profile_name": "keyboard",
            # Ngưỡng tin cậy khắt khe (0.65) để loại trừ hoàn toàn khe rãnh phím và chữ in
            "default_conf": float(os.getenv("YOLO_KEYBOARD_CONFIDENCE_THRESHOLD", "0.65")),
            "front_conf": float(os.getenv("YOLO_KEYBOARD_FRONT_CONF", "0.65")),
            # Vết xước trên bàn phím tối đa 3.5% diện tích (loại trừ box trùm cả cụm phím)
            "max_box_area": 0.035,
            # Chặn đường kẻ dài theo rãnh giữa các hàng phím
            "max_aspect_ratio": 12.0,
            # Phải nằm chắc chắn trên thân bàn phím, loại bỏ hoàn toàn lót chuột họa tiết
            "min_overlap_pct": 70.0,
            # Tuyệt đối không chạy bộ lọc nứt kính trên bàn phím
            "enable_crack_detector": False,
            "enhance_contrast": False,
            "roi_finder": "keyboard",
        }

    # 3. Laptop / Máy tính xách tay (mặt nhôm phẳng, màn hình trong)
    if any(kw in raw for kw in (
        "laptop", "macbook", "máy tính xách tay", "notebook", "thinkpad", "dell xps"
    )):
        return {
            "profile_name": "laptop",
            "default_conf": float(os.getenv("YOLO_LAPTOP_CONFIDENCE_THRESHOLD", "0.42")),
            "front_conf": float(os.getenv("YOLO_LAPTOP_FRONT_CONF", "0.38")),
            "max_box_area": 0.15,
            "max_aspect_ratio": 25.0,
            "min_overlap_pct": 60.0,
            "enable_crack_detector": False,
            "enhance_contrast": False,
            "roi_finder": "general",
        }

    # 4. Mặc định (Đồ gia dụng, Sách, Phụ kiện, Thiết bị khác)
    return {
        "profile_name": "general",
        "default_conf": float(os.getenv("YOLO_CONFIDENCE_THRESHOLD", "0.48")),
        "front_conf": float(os.getenv("YOLO_FRONT_CONF", "0.45")),
        "max_box_area": 0.10,
        "max_aspect_ratio": 20.0,
        "min_overlap_pct": 50.0,
        "enable_crack_detector": False,
        "enhance_contrast": False,
        "roi_finder": "general",
    }


def enhance_glass_contrast(image: Image.Image) -> Image.Image:
    """Tăng cường độ tương phản cục bộ bằng CLAHE cho bề mặt kính/màn hình bóng."""
    try:
        cv_img = cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)
        lab = cv2.cvtColor(cv_img, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.8, tileGridSize=(8, 8))
        cl = clahe.apply(l)
        enhanced_lab = cv2.merge((cl, a, b))
        enhanced_bgr = cv2.cvtColor(enhanced_lab, cv2.COLOR_LAB2BGR)
        return Image.fromarray(cv2.cvtColor(enhanced_bgr, cv2.COLOR_BGR2RGB))
    except Exception:
        return image


def extract_skin_and_hand_mask(cv_img: np.ndarray) -> np.ndarray:
    """Tạo mặt nạ nhận diện da người và ngón tay cầm sản phẩm bằng không gian màu YCrCb & HSV kết hợp."""
    h, w = cv_img.shape[:2]
    try:
        # Không gian YCrCb: nhạy với sắc tố da người
        ycrcb = cv2.cvtColor(cv_img, cv2.COLOR_BGR2YCrCb)
        lower_ycrcb = np.array([0, 133, 77], dtype=np.uint8)
        upper_ycrcb = np.array([255, 173, 127], dtype=np.uint8)
        mask_ycrcb = cv2.inRange(ycrcb, lower_ycrcb, upper_ycrcb)

        # Không gian HSV: bổ sung lọc độ bão hòa và độ sáng để tránh nhận diện sai bề mặt nhựa/kim loại
        hsv = cv2.cvtColor(cv_img, cv2.COLOR_BGR2HSV)
        lower_hsv = np.array([0, 30, 40], dtype=np.uint8)
        upper_hsv = np.array([25, 255, 255], dtype=np.uint8)
        mask_hsv = cv2.inRange(hsv, lower_hsv, upper_hsv)

        combined = cv2.bitwise_and(mask_ycrcb, mask_hsv)

        # Khử hạt nhiễu nhỏ, chỉ giữ mảng ngón tay đủ lớn (> 0.2% khung hình)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        cleaned = cv2.morphologyEx(combined, cv2.MORPH_OPEN, kernel, iterations=2)
        cleaned = cv2.dilate(cleaned, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)

        contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        min_hand_area = (w * h) * 0.002
        hand_mask = np.zeros((h, w), dtype=np.uint8)
        for cnt in contours:
            if cv2.contourArea(cnt) >= min_hand_area:
                cv2.drawContours(hand_mask, [cnt], -1, 255, -1)
        return hand_mask
    except Exception:
        return np.zeros((h, w), dtype=np.uint8)


def find_phone_roi(cv_img: np.ndarray) -> tuple[int, int, int, int] | None:
    """Định vị vùng khung máy smartphone trên nhiều mặt bàn khác nhau (bàn gỗ, bàn trắng, đệm tối)."""
    h, w = cv_img.shape[:2]
    gray = cv2.cvtColor(cv_img, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (7, 7), 0)

    # 1. Xác định độ sáng nền từ 4 mép rìa ảnh ngoài cùng
    border_pixels = np.concatenate([
        blurred[0, :], blurred[-1, :], blurred[:, 0], blurred[:, -1]
    ])
    bg_mean = float(np.mean(border_pixels))

    # 2. Ngưỡng thích ứng với kiểm tra cực tính (polarity check)
    _, otsu = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    if bg_mean > 115:
        # Nền sáng (mặt bàn gỗ vàng/trắng), điện thoại màu tối -> đảo ngược ngưỡng
        thresh = cv2.bitwise_not(otsu)
    else:
        thresh = otsu

    # Tăng cường biên cạnh
    edges = cv2.Canny(blurred, 30, 110)
    kernel_close = cv2.getStructuringElement(cv2.MORPH_RECT, (11, 11))
    combined = cv2.bitwise_or(thresh, edges)
    closed = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel_close, iterations=2)

    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    center_x, center_y = w / 2, h / 2
    min_area = (w * h) * 0.08
    max_area = (w * h) * 0.88

    candidates = []
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area < min_area or area > max_area:
            continue
        bx, by, bw, bh = cv2.boundingRect(cnt)
        aspect = max(bw, bh) / (min(bw, bh) + 1e-5)
        # Điện thoại thông minh thường có tỷ lệ dài/rộng từ 1.4 đến 3.2
        if aspect < 1.3 or aspect > 3.2:
            continue
        rect_area = bw * bh
        extent = area / rect_area
        if extent < 0.52:
            continue
        cnt_cx = bx + bw / 2
        cnt_cy = by + bh / 2
        dist_to_center = np.hypot(cnt_cx - center_x, cnt_cy - center_y) / max(w, h)
        if dist_to_center > 0.42:
            continue

        score = (area / (w * h)) * 1.5 + (1.0 - dist_to_center) * 2.0 + (extent * 1.0)
        candidates.append((score, (bx, by, bx + bw, by + bh)))

    if candidates:
        candidates.sort(key=lambda c: c[0], reverse=True)
        return candidates[0][1]

    # Dự phòng an toàn: Khung tâm chiếm 82%
    pad_w = int(w * 0.09)
    pad_h = int(h * 0.08)
    return (pad_w, pad_h, w - pad_w, h - pad_h)


def find_keyboard_roi(cv_img: np.ndarray) -> tuple[int, int, int, int] | None:
    """Định vị vùng thân bàn phím cơ bằng độ tương phản phân cực và mật độ phím, loại trừ lót chuột."""
    h, w = cv_img.shape[:2]
    gray = cv2.cvtColor(cv_img, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (7, 7), 0)

    # 1. Xác định cực tính nền từ 4 mép rìa ảnh ngoài cùng (thường là lót chuột gaming hoặc mặt bàn)
    border_pixels = np.concatenate([
        blurred[0, :], blurred[-1, :], blurred[:, 0], blurred[:, -1]
    ])
    bg_mean = float(np.mean(border_pixels))
    _, otsu = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    thresh = cv2.bitwise_not(otsu) if bg_mean > 115 else otsu

    kernel_close = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 15))
    closed = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, kernel_close, iterations=2)

    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    center_x, center_y = w / 2, h / 2
    min_area = (w * h) * 0.10
    max_area = (w * h) * 0.95

    candidates = []
    for cnt in contours:
        area = cv2.contourArea(cnt)
        if area < min_area or area > max_area:
            continue
        bx, by, bw, bh = cv2.boundingRect(cnt)
        aspect = max(bw, bh) / (min(bw, bh) + 1e-5)
        # Bàn phím cơ thường có tỷ lệ dài/rộng từ 1.3 đến 4.5
        if aspect < 1.3 or aspect > 4.5:
            continue
        rect_area = bw * bh
        extent = area / (rect_area + 1e-5)
        if extent < 0.40:
            continue
        cnt_cx = bx + bw / 2
        cnt_cy = by + bh / 2
        dist_to_center = np.hypot(cnt_cx - center_x, cnt_cy - center_y) / max(w, h)
        if dist_to_center > 0.45:
            continue

        score = (area / (w * h)) * 1.5 + (1.0 - dist_to_center) * 2.0 + (extent * 1.0)
        candidates.append((score, (bx, by, bx + bw, by + bh)))

    if candidates:
        candidates.sort(key=lambda c: c[0], reverse=True)
        return candidates[0][1]

    # Nhánh dự phòng 2: Dò theo cạnh Canny khi độ sáng phím tiệp màu lót chuột
    edges = cv2.Canny(blurred, 40, 130)
    k_canny = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 15))
    closed_edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, k_canny, iterations=2)
    contours_canny, _ = cv2.findContours(closed_edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    for cnt in contours_canny:
        area = cv2.contourArea(cnt)
        if area < min_area or area > max_area:
            continue
        bx, by, bw, bh = cv2.boundingRect(cnt)
        aspect = max(bw, bh) / (min(bw, bh) + 1e-5)
        if 1.3 <= aspect <= 4.5:
            candidates.append((area, (bx, by, bx + bw, by + bh)))
    if candidates:
        candidates.sort(key=lambda c: c[0], reverse=True)
        return candidates[0][1]

    # Nhánh dự phòng 3: Lấy khung tâm chiếm 84% ảnh
    pad_w = int(w * 0.08)
    pad_h = int(h * 0.08)
    return (pad_w, pad_h, w - pad_w, h - pad_h)


def compute_box_iou(boxA, boxB) -> float:
    """Tính Intersection-over-Union (IoU) giữa 2 bounding box."""
    xA = max(boxA[0], boxB[0])
    yA = max(boxA[1], boxB[1])
    xB = min(boxA[2], boxB[2])
    yB = min(boxA[3], boxB[3])
    interArea = max(0.0, xB - xA) * max(0.0, yB - yA)
    boxAArea = max(1.0, (boxA[2] - boxA[0]) * (boxA[3] - boxA[1]))
    boxBArea = max(1.0, (boxB[2] - boxB[0]) * (boxB[3] - boxB[1]))
    return interArea / float(boxAArea + boxBArea - interArea)


def detect_glass_cracks_and_scratches(
    cv_img: np.ndarray,
    product_bounds: tuple[int, int, int, int] | None = None,
    is_phone_front: bool = True
) -> list[dict]:
    """Phát hiện chuyên sâu vết nứt vỡ kính mạng nhện (spiderweb crack) và vết xước sắc nét trên mặt kính."""
    h, w = cv_img.shape[:2]
    if product_bounds:
        px1, py1, px2, py2 = product_bounds
    else:
        px1, py1, px2, py2 = 0, 0, w, h

    # Thu hẹp nhẹ 3% vào trong lòng màn hình để tránh phản quang mép viền kim loại
    inset_x = int((px2 - px1) * 0.035)
    inset_y = int((py2 - py1) * 0.035)
    rx1, ry1 = px1 + inset_x, py1 + inset_y
    rx2, ry2 = px2 - inset_x, py2 - inset_y

    if rx2 <= rx1 or ry2 <= ry1:
        return []

    roi = cv_img[ry1:ry2, rx1:rx2]
    roi_h, roi_w = roi.shape[:2]
    if roi_h < 30 or roi_w < 30:
        return []

    gray_roi = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)

    # 1. Tăng cường tương phản cục bộ CLAHE
    clahe = cv2.createCLAHE(clipLimit=3.5, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray_roi)

    # 2. Trích xuất tia sáng khúc xạ và đường gãy nứt qua Top-Hat & Black-Hat
    k_size = 7
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k_size, k_size))
    tophat = cv2.morphologyEx(enhanced, cv2.MORPH_TOPHAT, kernel)
    blackhat = cv2.morphologyEx(enhanced, cv2.MORPH_BLACKHAT, kernel)
    ridge_features = cv2.max(tophat, blackhat)

    # 3. Trích xuất biên tần số cao qua Laplacian
    laplacian = cv2.Laplacian(enhanced, cv2.CV_16S, ksize=3)
    laplacian_abs = cv2.convertScaleAbs(laplacian)

    # Năng lượng vết nứt tổng hợp
    combined_energy = cv2.addWeighted(ridge_features, 0.65, laplacian_abs, 0.35, 0)
    blurred_energy = cv2.GaussianBlur(combined_energy, (3, 3), 0)

    # 4. Ngưỡng thích ứng bóc tách các tia nứt vỡ
    crack_bin = cv2.adaptiveThreshold(
        blurred_energy,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        15,
        -5
    )

    # Lọc bỏ hạt nhiễu nhỏ (< 6px)
    nb_components, output, stats, _ = cv2.connectedComponentsWithStats(crack_bin, connectivity=8)
    clean_bin = np.zeros_like(crack_bin)

    valid_components = []
    for i in range(1, nb_components):
        c_area = stats[i, cv2.CC_STAT_AREA]
        c_w = stats[i, cv2.CC_STAT_WIDTH]
        c_h = stats[i, cv2.CC_STAT_HEIGHT]
        c_len = max(c_w, c_h)
        # Tia nứt/xước là các đoạn mảnh có chiều dài đáng kể
        if c_area >= 6 and c_len >= 12:
            clean_bin[output == i] = 255
            valid_components.append((stats[i, cv2.CC_STAT_LEFT], stats[i, cv2.CC_STAT_TOP], c_w, c_h, c_len))

    if not valid_components:
        return []

    # 5. Cụm các nhánh nứt lân cận lại thành vùng tổn hại thống nhất (spiderweb clustering)
    cluster_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))
    dilated = cv2.dilate(clean_bin, cluster_kernel, iterations=1)
    damage_contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    defects = []
    screen_area = float(roi_w * roi_h)
    full_image_area = float(w * h)

    for cnt in damage_contours:
        bx, by, bw, bh = cv2.boundingRect(cnt)
        box_area = bw * bh
        box_area_ratio_screen = box_area / screen_area

        # Đếm số lượng tia nứt nằm trong cụm này
        inside_segments = [
            comp for comp in valid_components
            if bx <= (comp[0] + comp[2] / 2) <= bx + bw and by <= (comp[1] + comp[3] / 2) <= by + bh
        ]
        num_segments = len(inside_segments)
        cluster_crack_len = sum(c[4] for c in inside_segments)

        # Chuyển đổi tọa độ box về hệ tọa độ ảnh gốc
        gx1 = rx1 + bx
        gy1 = ry1 + by
        gx2 = rx1 + bx + bw
        gy2 = ry1 + by + bh

        full_area_ratio = (bw * bh) / full_image_area

        # Nhận diện mạng nhện nứt kính: nhiều nhánh đan xen hoặc diện tích nứt lớn
        is_spiderweb = (num_segments >= 3 and cluster_crack_len >= 80) or (box_area_ratio_screen > 0.08 and cluster_crack_len >= 110)
        is_significant_crack = (num_segments >= 2 and cluster_crack_len >= 45) or (cluster_crack_len >= 55 and (bw > roi_w * 0.22 or bh > roi_h * 0.22))

        if is_spiderweb or is_significant_crack:
            conf = min(0.96, 0.78 + (cluster_crack_len / 500.0) * 0.18)
            defects.append({
                "class": "crack",
                "label": "Vết nứt vỡ kính",
                "confidence": round(float(conf), 4),
                "bbox": [float(gx1), float(gy1), float(gx2), float(gy2)],
                "area_percent": round(full_area_ratio * 100, 3),
                "area_ratio": full_area_ratio,
                "overlap_with_product": 100.0,
            })
        elif cluster_crack_len >= 32:
            defects.append({
                "class": "scratch_large",
                "label": "Vết xước lớn",
                "confidence": 0.74,
                "bbox": [float(gx1), float(gy1), float(gx2), float(gy2)],
                "area_percent": round(full_area_ratio * 100, 3),
                "area_ratio": full_area_ratio,
                "overlap_with_product": 100.0,
            })
        elif cluster_crack_len >= 16:
            defects.append({
                "class": "scratch_small",
                "label": "Vết xước",
                "confidence": 0.65,
                "bbox": [float(gx1), float(gy1), float(gx2), float(gy2)],
                "area_percent": round(full_area_ratio * 100, 3),
                "area_ratio": full_area_ratio,
                "overlap_with_product": 100.0,
            })

    return defects


def isolate_foreground_product(
    image: Image.Image,
    angle: str = "front",
    is_phone: bool = False,
    roi_finder: str | None = None,
) -> tuple[Image.Image, tuple[int, int, int, int] | None, np.ndarray | None]:
    """Tách và làm mờ phông nền xung quanh sản phẩm, trừ ngón tay người cầm, trả về ảnh, bounding box và hand mask."""
    product_bounds = None
    hand_mask = None
    finder = roi_finder or ("phone" if is_phone else "general")
    try:
        cv_img = cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)
        h, w = cv_img.shape[:2]

        # Trích xuất mặt nạ ngón tay / da người đang cầm máy
        hand_mask = extract_skin_and_hand_mask(cv_img)

        # 1. Với điện thoại: Ưu tiên dùng bộ dò hình học đa cực tính
        if finder == "phone":
            phone_roi = find_phone_roi(cv_img)
            if phone_roi:
                product_bounds = phone_roi
                mask = np.zeros((h, w), dtype=np.uint8)
                px1, py1, px2, py2 = phone_roi
                cv2.rectangle(mask, (px1, py1), (px2, py2), 255, -1)

                # Làm mờ phông nền xung quanh (mặt bàn gỗ) để tránh nhận diện nhầm vân gỗ,
                # giữ cho thân máy bên trong hoàn toàn sắc nét và nguyên vẹn
                blurred_bg = cv2.GaussianBlur(cv_img, (25, 25), 0)
                mask_3c = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR) / 255.0
                isolated_bgr = (cv_img * mask_3c + blurred_bg * (1.0 - mask_3c)).astype(np.uint8)
                return Image.fromarray(cv2.cvtColor(isolated_bgr, cv2.COLOR_BGR2RGB)), product_bounds, hand_mask

        # 2. Với bàn phím cơ: Định vị khung vỏ phím, làm mờ họa tiết lót chuột gaming
        elif finder == "keyboard":
            kb_roi = find_keyboard_roi(cv_img)
            if kb_roi:
                product_bounds = kb_roi
                mask = np.zeros((h, w), dtype=np.uint8)
                px1, py1, px2, py2 = kb_roi
                cv2.rectangle(mask, (px1, py1), (px2, py2), 255, -1)

                blurred_bg = cv2.GaussianBlur(cv_img, (35, 35), 0)
                mask_3c = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR) / 255.0
                isolated_bgr = (cv_img * mask_3c + blurred_bg * (1.0 - mask_3c)).astype(np.uint8)
                return Image.fromarray(cv2.cvtColor(isolated_bgr, cv2.COLOR_BGR2RGB)), product_bounds, hand_mask

        is_side_angle = angle in ("left", "right", "top", "bottom")

        gray = cv2.cvtColor(cv_img, cv2.COLOR_BGR2GRAY)
        blur_kernel = (5, 5) if is_side_angle else (7, 7)
        blurred = cv2.GaussianBlur(gray, blur_kernel, 0)

        # Kiểm tra độ sáng nền viền ngoài
        border_pixels = np.concatenate([blurred[0, :], blurred[-1, :], blurred[:, 0], blurred[:, -1]])
        bg_mean = float(np.mean(border_pixels))
        _, thresh = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        if bg_mean > 120:
            thresh = cv2.bitwise_not(thresh)

        edges = cv2.Canny(blurred, 40, 140)
        combined = cv2.bitwise_or(thresh, edges)

        # Trừ ngón tay ra khỏi khối sản phẩm để ngón tay không bị dính liền vào thân sản phẩm
        if hand_mask is not None and cv2.countNonZero(hand_mask) > 0:
            combined = cv2.bitwise_and(combined, cv2.bitwise_not(hand_mask))

        morph_kernel_size = (9, 9) if is_side_angle else (15, 15)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, morph_kernel_size)
        iterations = 1 if is_side_angle else 2
        closed = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel, iterations=iterations)

        contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        mask = np.zeros((h, w), dtype=np.uint8)
        center_x, center_y = w // 2, h // 2
        min_product_area = (w * h) * 0.05 if is_side_angle else (w * h) * 0.08

        product_contours = []
        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < min_product_area:
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            dist_to_center = np.hypot((x + bw / 2) - center_x, (y + bh / 2) - center_y)
            if dist_to_center < max(w, h) * 0.48:
                product_contours.append((area, cnt, (x, y, x + bw, y + bh)))

        if product_contours:
            product_contours.sort(key=lambda item: item[0], reverse=True)
            best_cnt = product_contours[0][1]
            bx1, by1, bx2, by2 = product_contours[0][2]
            pad_x = int((bx2 - bx1) * 0.04)
            pad_y = int((by2 - by1) * 0.04)
            product_bounds = (
                max(0, bx1 - pad_x),
                max(0, by1 - pad_y),
                min(w, bx2 + pad_x),
                min(h, by2 + pad_y),
            )

            hull = cv2.convexHull(best_cnt)
            cv2.drawContours(mask, [hull], -1, 255, -1)
            dilate_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 15) if is_side_angle else (25, 25))
            mask = cv2.dilate(mask, dilate_kernel, iterations=1)

            blurred_bg = cv2.GaussianBlur(cv_img, (25, 25), 0)
            mask_3c = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR) / 255.0
            isolated_bgr = (cv_img * mask_3c + blurred_bg * (1.0 - mask_3c)).astype(np.uint8)
            return Image.fromarray(cv2.cvtColor(isolated_bgr, cv2.COLOR_BGR2RGB)), product_bounds, hand_mask
    except Exception:
        return image, None, hand_mask
    return image, product_bounds, hand_mask


def is_valid_defect_box(
    coordinates_xyxy,
    image_width: int,
    image_height: int,
    product_bounds: tuple[int, int, int, int] | None = None,
    hand_mask: np.ndarray | None = None,
    is_phone_screen: bool = False,
    max_box_area_ratio: float = 0.60,
    max_aspect_ratio: float = 25.0,
    min_overlap_pct: float = 50.0,
) -> bool:
    """Lọc bỏ các nhận diện viền rìa ảnh, dây cáp, ngón tay hoặc ngoài phạm vi sản phẩm."""
    x1, y1, x2, y2 = coordinates_xyxy
    box_w = max(0.0, x2 - x1)
    box_h = max(0.0, y2 - y1)
    # 1. Điểm nhiễu cực nhỏ: chỉ loại bỏ nếu cả 2 cạnh đều < 2px hoặc cạnh dài nhất < 4px.
    # Vết xước tóc (hairline scratch) mảnh 2px x 30px vẫn được GIỮ LẠI.
    if (box_w < 2 and box_h < 2) or max(box_w, box_h) < 4:
        return False

    # 2. Lọc ngón tay người cầm: nếu box có > 35% pixel thuộc vùng da/ngón tay -> bỏ qua ngay!
    if hand_mask is not None:
        bx1, by1 = max(0, int(x1)), max(0, int(y1))
        bx2, by2 = min(image_width, int(x2)), min(image_height, int(y2))
        box_area = (bx2 - bx1) * (by2 - by1)
        if box_area > 0:
            finger_pixels = cv2.countNonZero(hand_mask[by1:by2, bx1:bx2])
            if (finger_pixels / box_area) > 0.35:
                return False

    margin_x = image_width * BORDER_MARGIN_RATIO
    margin_y = image_height * BORDER_MARGIN_RATIO

    # 3. Loại bỏ box sát mép viền ngoài cùng ảnh
    if x1 <= margin_x and x2 <= margin_x * 2.5:
        return False
    if y1 <= margin_y and y2 <= margin_y * 2.5:
        return False
    if x2 >= (image_width - margin_x) and x1 >= (image_width - margin_x * 2.5):
        return False
    if y2 >= (image_height - margin_y) and y1 >= (image_height - margin_y * 2.5):
        return False

    # 4. Tỷ lệ dài/rộng (Aspect ratio):
    # Vết cào trên kính màn hình có thể rất dài và mảnh (aspect ratio 1:30 đến 1:45).
    # Chỉ loại bỏ nếu tỷ lệ cực đoan VÀ kéo dài hơn 40% kích thước ảnh (như dây cáp sạc, cạnh bàn).
    aspect_ratio = box_w / (box_h + 1e-6)
    effective_max_aspect = 45.0 if is_phone_screen else max_aspect_ratio
    if aspect_ratio > effective_max_aspect or aspect_ratio < (1.0 / effective_max_aspect):
        if max(box_w, box_h) > max(image_width, image_height) * 0.4:
            return False

    # 5. Loại bỏ box quá to (vượt ngưỡng cho phép theo profile danh mục, bàn phím tối đa 3.5%)
    area_ratio = (box_w * box_h) / (image_width * image_height)
    if area_ratio > max_box_area_ratio:
        return False

    # 6. Nếu xác định được vùng sản phẩm, kiểm tra tâm defect box có nằm trên sản phẩm không
    if product_bounds is not None:
        px1, py1, px2, py2 = product_bounds
        cx = (x1 + x2) / 2
        cy = (y1 + y2) / 2
        if cx < px1 or cx > px2 or cy < py1 or cy > py2:
            return False

        # Kiểm tra tỷ lệ overlap với sản phẩm
        inter_x1 = max(x1, px1)
        inter_y1 = max(y1, py1)
        inter_x2 = min(x2, px2)
        inter_y2 = min(y2, py2)
        inter_w = max(0.0, inter_x2 - inter_x1)
        inter_h = max(0.0, inter_y2 - inter_y1)
        overlap_pct = (inter_w * inter_h) / (box_w * box_h + 1e-6) * 100
        effective_min_overlap = 35.0 if is_phone_screen else min_overlap_pct
        if overlap_pct < effective_min_overlap:
            return False

    return True


def resolve_model_path() -> Path:
    env_path = os.getenv("YOLO_MODEL_PATH")
    if env_path:
        return Path(env_path).resolve()
    if PRIMARY_MODEL_PATH.is_file():
        return PRIMARY_MODEL_PATH.resolve()
    if FALLBACK_MODEL_PATH.is_file():
        return FALLBACK_MODEL_PATH.resolve()
    return PRIMARY_MODEL_PATH.resolve()


def map_defect_class(raw_name: str) -> tuple[str, str]:
    cleaned = raw_name.strip().lower().replace(" ", "_")
    if cleaned in DEFECT_CLASSES:
        return cleaned, DEFECT_CLASSES[cleaned]
    # Fallback cho model 1-class (như class '0', 'defect', 'scratch')
    return "scratch_small", "vết xước"


def get_model():
    global _model
    with _model_lock:
        if _model is not None:
            return _model

        model_path = resolve_model_path()
        if not model_path.is_file():
            raise HTTPException(
                status_code=503,
                detail=f"Chưa có model YOLOv8 tại {model_path}. Hãy kiểm tra weights.pt hoặc train model theo training/README.md.",
            )
        try:
            from ultralytics import YOLO

            _model = YOLO(str(model_path))
        except ImportError as error:
            raise HTTPException(
                status_code=503,
                detail="Thiếu thư viện YOLOv8. Hãy cài training/requirements-yolo.txt.",
            ) from error
        return _model


@app.get("/health")
def health_check():
    """Kiểm tra trạng thái hoạt động của dịch vụ YOLOv8."""
    model_path = resolve_model_path()
    model_ready = model_path.is_file()
    return {
        "status": "ok",
        "service": "UniMart YOLOv8 Condition Service",
        "model_path": str(model_path),
        "model_ready": model_ready,
    }


def class_name_for(model, class_index: int) -> str:
    names = model.names
    name = names[class_index] if isinstance(names, list) else names[class_index]
    return str(name).strip().lower().replace(" ", "_")


@app.post("/analyze")
async def analyze_condition(
    front: UploadFile = File(...),
    back: UploadFile = File(...),
    left: UploadFile | None = File(None),
    right: UploadFile | None = File(None),
    top: UploadFile | None = File(None),
    bottom: UploadFile | None = File(None),
    category: str | None = Form(None),
    product_name: str | None = Form(None),
):
    profile = get_category_profile(category, product_name)
    is_phone = (profile["profile_name"] == "smartphone")

    upload_map = {
        "front": front,
        "back": back,
        "left": left,
        "right": right,
        "top": top,
        "bottom": bottom,
    }
    # Chỉ giữ các góc thực sự được truyền lên (front & back là bắt buộc)
    active_uploads = {k: v for k, v in upload_map.items() if v is not None}

    images_dict = {}
    for angle, upload in active_uploads.items():
        try:
            content = await upload.read()
            if not content:
                continue
            raw_img = Image.open(BytesIO(content))
            # Tự động xoay chuẩn theo metadata EXIF (đặc biệt khi chụp từ điện thoại)
            images_dict[angle] = ImageOps.exif_transpose(raw_img).convert("RGB")
        except (UnidentifiedImageError, OSError) as error:
            raise HTTPException(status_code=400, detail=f"Ảnh góc {angle} không đọc được.") from error

    if "front" not in images_dict or "back" not in images_dict:
        raise HTTPException(status_code=400, detail="Thiếu ảnh bắt buộc (front và back).")

    active_angles = list(images_dict.keys())
    images = [images_dict[a] for a in active_angles]

    model = get_model()
    # Tiền xử lý cô lập sản phẩm, làm mờ vân bàn / cảnh nền và xác định bounding box sản phẩm theo profile
    processed_tuples = [
        isolate_foreground_product(
            images_dict[angle],
            angle=angle,
            is_phone=is_phone,
            roi_finder=profile["roi_finder"]
        ) if ENABLE_BG_ISOLATION else (images_dict[angle], None, None)
        for angle in active_angles
    ]
    # Với bề mặt kính/màn hình bóng: áp dụng CLAHE tăng tương phản vết xước nếu profile yêu cầu
    processed_images = [
        enhance_glass_contrast(t[0]) if (profile["enhance_contrast"] and angle in ("front", "back")) else t[0]
        for angle, t in zip(active_angles, processed_tuples)
    ]
    product_bounds_list = [t[1] for t in processed_tuples]
    hand_mask_list = [t[2] for t in processed_tuples]

    effective_conf = min(profile["front_conf"], profile["default_conf"])
    effective_imgsz = 1024 if is_phone else 640

    try:
        with _inference_lock:
            predictions = model.predict(
                source=processed_images,
                imgsz=effective_imgsz,
                conf=effective_conf,
                verbose=False,
            )
        model_classes = [class_name_for(model, index) for index in range(len(model.names))]
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"Lỗi suy luận YOLOv8: {error}") from error

    defects = []
    detections_by_angle = {}
    side_notes = {}
    issues = []
    for angle, image, prediction, product_bounds, hand_mask in zip(
        active_angles, images, predictions, product_bounds_list, hand_mask_list
    ):
        image_width, image_height = image.size
        angle_defects = []
        angle_min_conf = profile["front_conf"] if angle == "front" else profile["default_conf"]
        boxes = prediction.boxes
        if boxes is not None:
            coordinates = boxes.xyxy.cpu().tolist()
            class_ids = boxes.cls.cpu().tolist()
            confidences = boxes.conf.cpu().tolist()
            for coordinates_xyxy, class_id, confidence in zip(coordinates, class_ids, confidences):
                if float(confidence) < angle_min_conf:
                    continue

                if not is_valid_defect_box(
                    coordinates_xyxy,
                    image_width,
                    image_height,
                    product_bounds,
                    hand_mask=hand_mask,
                    is_phone_screen=(is_phone and angle == "front"),
                    max_box_area_ratio=profile["max_box_area"],
                    max_aspect_ratio=profile["max_aspect_ratio"],
                    min_overlap_pct=profile["min_overlap_pct"],
                ):
                    continue
                raw_class_name = model_classes[int(class_id)] if int(class_id) < len(model_classes) else "scratch_small"
                defect_class, defect_label = map_defect_class(raw_class_name)
                x1, y1, x2, y2 = coordinates_xyxy
                box_width = max(0.0, min(image_width, x2) - max(0.0, x1))
                box_height = max(0.0, min(image_height, y2) - max(0.0, y1))
                area_ratio = (box_width * box_height) / (image_width * image_height)

                overlap = 100.0
                if product_bounds:
                    px1, py1, px2, py2 = product_bounds
                    inter_w = max(0.0, min(x2, px2) - max(x1, px1))
                    inter_h = max(0.0, min(y2, py2) - max(y1, py1))
                    overlap = round((inter_w * inter_h) / (box_width * box_height + 1e-6) * 100, 1)

                defect = {
                    "angle": angle,
                    "class": defect_class,
                    "label": defect_label,
                    "confidence": round(float(confidence), 4),
                    "bbox": [round(value, 1) for value in coordinates_xyxy],
                    "area_percent": round(area_ratio * 100, 3),
                    "area_ratio": area_ratio,
                    "overlap_with_product": overlap,
                }
                defects.append(defect)
                angle_defects.append(defect)

        # Bổ trợ chuyên sâu cho mặt kính điện thoại (chỉ kích hoạt khi profile cho phép nứt kính)
        if profile["enable_crack_detector"] and angle in ("front", "back"):
            cv_img_orig = cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)
            crack_candidates = detect_glass_cracks_and_scratches(
                cv_img_orig,
                product_bounds=product_bounds,
                is_phone_front=(angle == "front"),
            )
            for crack_cand in crack_candidates:
                crack_cand["angle"] = angle
                # Kiểm tra hợp nhất IoU với các box YOLO đã phát hiện
                merged = False
                c_box = crack_cand["bbox"]
                for existing in angle_defects:
                    e_box = existing["bbox"]
                    if compute_box_iou(c_box, e_box) > 0.20:
                        merged = True
                        if crack_cand["class"] == "crack":
                            existing["class"] = "crack"
                            existing["label"] = crack_cand["label"]
                            existing["confidence"] = max(existing.get("confidence", 0.0), crack_cand["confidence"])
                        break
                if not merged:
                    defects.append(crack_cand)
                    angle_defects.append(crack_cand)

        detections_by_angle[angle] = {
            "count": len(angle_defects),
            "product_detected": product_bounds is not None,
            "product_bounds": list(product_bounds) if product_bounds else None,
            "defects": [
                {key: value for key, value in defect.items() if key != "area_ratio"}
                for defect in angle_defects
            ],
        }
        if angle_defects:
            details = ", ".join(
                f"{defect['label']} ({defect['area_percent']}% diện tích ảnh)"
                for defect in angle_defects
            )
            side_notes[angle] = f"Phát hiện {len(angle_defects)} khung lỗi: {details}."
            issues.extend(
                f"Ảnh {angle}: {defect['label']} chiếm {defect['area_percent']}% diện tích ảnh."
                for defect in angle_defects
            )
        else:
            side_notes[angle] = "Không phát hiện khung lỗi."

    score = score_defects(defects)
    return {
        "overall_condition_percent": score["overall_condition_percent"],
        "condition_label": score["condition_label"],
        "defect_count": score["defect_count"],
        "total_defect_area_percent": score["total_defect_area_percent"],
        "detections_by_angle": detections_by_angle,
        "defects": [
            {key: value for key, value in defect.items() if key != "area_ratio"}
            for defect in defects
        ],
        "side_notes": side_notes,
        "issues": issues,
        "inspection_profile": profile["profile_name"],
        "model": "YOLOv8 object detection",
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("YOLO_PORT", "8001")))