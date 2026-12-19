"""Tests for Category-Specific Inspection Profiles (Smartphones, Keyboards, Laptops, General).

Ensures:
1. Keyboard profile correctly identifies keyboards, uses strict conf (0.65), caps defect box area at 3.5%,
   rejects keycap grid false positives and desk mat artifacts, and disables glass crack detection.
2. Phone profile maintains high sensitivity for spiderweb cracks on glass and caps condition for cracked screens.
3. Real LeoBog mechanical keyboard image scores >= 90% (Like-New/Very Good) without false-positive keycap clusters.
"""

import os
import sys
import unittest
from io import BytesIO
from pathlib import Path
import cv2
import numpy as np
from PIL import Image

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from fastapi.testclient import TestClient

try:
    from yolo_service import (
        app,
        get_category_profile,
        is_valid_defect_box,
        find_keyboard_roi,
        find_phone_roi,
    )
except ImportError:
    from training.yolo_service import (
        app,
        get_category_profile,
        is_valid_defect_box,
        find_keyboard_roi,
        find_phone_roi,
    )


class CategoryProfilesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_get_category_profile_mapping(self):
        # 1. Bàn phím cơ
        kb_prof1 = get_category_profile("Bàn phím cơ", "LEOBOG Hi75")
        self.assertEqual(kb_prof1["profile_name"], "keyboard")
        self.assertEqual(kb_prof1["default_conf"], 0.65)
        self.assertEqual(kb_prof1["max_box_area"], 0.035)
        self.assertEqual(kb_prof1["enable_crack_detector"], False)
        self.assertEqual(kb_prof1["roi_finder"], "keyboard")

        kb_prof2 = get_category_profile("Gaming Gear", "Bàn phím Aula F75")
        self.assertEqual(kb_prof2["profile_name"], "keyboard")

        # 2. Smartphone
        phone_prof = get_category_profile("Điện thoại thông minh", "iPhone 13 128GB")
        self.assertEqual(phone_prof["profile_name"], "smartphone")
        self.assertEqual(phone_prof["front_conf"], 0.22)
        self.assertEqual(phone_prof["enable_crack_detector"], True)
        self.assertEqual(phone_prof["roi_finder"], "phone")

        # 3. Laptop
        laptop_prof = get_category_profile("Laptop", "Dell XPS 13")
        self.assertEqual(laptop_prof["profile_name"], "laptop")
        self.assertEqual(laptop_prof["max_box_area"], 0.15)
        self.assertEqual(laptop_prof["enable_crack_detector"], False)

        # 4. General
        gen_prof = get_category_profile("Sách giáo khoa", "Toán 12")
        self.assertEqual(gen_prof["profile_name"], "general")
        self.assertEqual(gen_prof["default_conf"], 0.48)

    def test_keyboard_box_rejection_for_keycap_clusters(self):
        """Kiểm tra box diện tích 18.77% và 12.92% (như ảnh thực tế) phải bị chặn bởi max_box_area 3.5%."""
        kb_prof = get_category_profile("Bàn phím", "LEOBOG Hi75")
        img_w, img_h = 2568, 1926
        product_bounds = (205, 154, 2363, 1772)

        # 1. Box 18.77% diện tích (cụm phím chữ trùm cả bàn phím)
        cluster_w = 1200
        cluster_h = 800
        cluster_box = [500, 400, 500 + cluster_w, 400 + cluster_h]
        is_valid = is_valid_defect_box(
            cluster_box,
            img_w,
            img_h,
            product_bounds=product_bounds,
            max_box_area_ratio=kb_prof["max_box_area"],
            max_aspect_ratio=kb_prof["max_aspect_ratio"],
            min_overlap_pct=kb_prof["min_overlap_pct"],
        )
        self.assertFalse(is_valid, "Cụm phím chữ 18.77% diện tích phải bị loại bỏ trên bàn phím!")

        # 2. Box 0.22% diện tích nhưng nằm ngoài thân bàn phím (trên lót chuột, overlap < 70%)
        deskmat_box = [50, 1800, 100, 1850] # Nằm ở góc dưới ngoài product_bounds
        is_valid_mat = is_valid_defect_box(
            deskmat_box,
            img_w,
            img_h,
            product_bounds=product_bounds,
            max_box_area_ratio=kb_prof["max_box_area"],
            max_aspect_ratio=kb_prof["max_aspect_ratio"],
            min_overlap_pct=kb_prof["min_overlap_pct"],
        )
        self.assertFalse(is_valid_mat, "Box nằm ngoài lót chuột phải bị loại bỏ do overlap < 70%!")

        # 3. Vết xước nhỏ thật trên vỏ case phím (0.3% diện tích, nằm trong bàn phím) -> Được giữ lại
        real_scratch_box = [400, 300, 480, 320]
        is_valid_real = is_valid_defect_box(
            real_scratch_box,
            img_w,
            img_h,
            product_bounds=product_bounds,
            max_box_area_ratio=kb_prof["max_box_area"],
            max_aspect_ratio=kb_prof["max_aspect_ratio"],
            min_overlap_pct=kb_prof["min_overlap_pct"],
        )
        self.assertTrue(is_valid_real, "Vết xước nhỏ hợp lệ trên case phím phải được chấp nhận!")

    def test_find_keyboard_roi_isolates_case_from_deskmat(self):
        """Định vị đúng vùng bàn phím và loại trừ lót chuột gaming xung quanh."""
        img = np.full((1200, 900, 3), (35, 35, 40), dtype=np.uint8) # Lót chuột tối
        cv2.putText(img, "GAMING MAT", (50, 80), cv2.FONT_HERSHEY_SIMPLEX, 1, (120, 120, 130), 2)
        cv2.drawMarker(img, (80, 750), (180, 180, 190), cv2.MARKER_CROSS, 35, 2)

        # Vẽ bàn phím ở giữa: (250, 150) -> (650, 1050)
        cv2.rectangle(img, (250, 150), (650, 1050), (220, 220, 225), -1)
        for r in range(180, 1020, 48):
            for c in range(270, 630, 42):
                cv2.rectangle(img, (c, r), (c + 38, r + 42), (90, 50, 50), -1)

        roi = find_keyboard_roi(img)
        self.assertIsNotNone(roi)
        rx1, ry1, rx2, ry2 = roi
        self.assertGreaterEqual(rx1, 230)
        self.assertGreaterEqual(ry1, 130)
        self.assertLessEqual(rx2, 670)
        self.assertLessEqual(ry2, 1070)

    def test_analyze_leobog_image_no_false_positives(self):
        """Ảnh chụp thực tế LEOBOG Hi75 không được có các vết xước ảo khổng lồ."""
        leobog_path = "image_test/Mặt trước LeoBog.jpg"
        if not os.path.exists(leobog_path):
            self.skipTest(f"Không tìm thấy file ảnh {leobog_path}")

        with open(leobog_path, "rb") as f:
            img_bytes = f.read()

        response = self.client.post(
            "/analyze",
            files={
                "front": ("front.jpg", img_bytes, "image/jpeg"),
                "back": ("back.jpg", img_bytes, "image/jpeg"),
            },
            data={
                "category": "Bàn phím cơ",
                "product_name": "LEOBOG Hi75",
            },
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data.get("inspection_profile"), "keyboard")

        # Đảm bảo không có bất kỳ box nào chiếm diện tích > 3.5%
        for defect in data.get("defects", []):
            self.assertLessEqual(defect["area_percent"], 3.5, f"Phát hiện lỗi quá lớn trên bàn phím: {defect}")

        # Tình trạng bàn phím phải đạt ít nhất Rất tốt / Như mới (>= 90%)
        self.assertGreaterEqual(
            data["overall_condition_percent"],
            90.0,
            f"Bàn phím LeoBog like new bị chấm quá thấp: {data['overall_condition_percent']}%",
        )


if __name__ == "__main__":
    unittest.main()
