"""Convert YOLO defect boxes from six product views into a condition score with angle weights."""

ANGLES = ("front", "back", "left", "right", "top", "bottom")
SMALL_SCRATCH_MAX_AREA = 0.005
LARGE_DAMAGE_AREA = 0.15
SEVERE_DAMAGE_AREA = 0.02

# Trọng số tác động thị giác theo góc chụp:
# Mặt trước (màn hình / phím bấm) ảnh hưởng nặng nhất; mặt sau / cạnh đáy ít ảnh hưởng hơn
ANGLE_WEIGHTS = {
    "front": 1.3,
    "top": 1.0,
    "left": 1.0,
    "right": 1.0,
    "back": 0.8,
    "bottom": 0.8,
}


def label_for_percent(percent: int) -> str:
    if percent >= 95:
        return "Như mới"
    if percent >= 80:
        return "Rất tốt"
    if percent >= 60:
        return "Khá"
    return "Cũ"


def score_defects(defects: list[dict]) -> dict:
    """Score detections with normalized box areas (0..1) across all six views taking angle weights into account."""
    defects = [defect for defect in defects if defect["class"] in {
        "scratch_small", "scratch_large", "dent", "crack", "peeling"
    }]
    count = len(defects)
    total_area = sum(max(0.0, min(1.0, float(defect["area_ratio"]))) for defect in defects)
    weighted_area = sum(
        max(0.0, min(1.0, float(defect["area_ratio"]))) * ANGLE_WEIGHTS.get(defect.get("angle", "front"), 1.0)
        for defect in defects
    )
    weighted_count = sum(
        ANGLE_WEIGHTS.get(defect.get("angle", "front"), 1.0)
        for defect in defects
    )

    has_crack = any(defect["class"] == "crack" for defect in defects)
    has_front_crack = any(defect["class"] == "crack" and defect.get("angle") == "front" for defect in defects)

    severe = has_crack or any(
        defect["class"] == "peeling"
        and defect["area_ratio"] >= SEVERE_DAMAGE_AREA
        for defect in defects
    ) or any(defect["area_ratio"] >= LARGE_DAMAGE_AREA for defect in defects)

    tiny_side_scratches = (
        1 <= count <= 2
        and all(
            defect["class"] == "scratch_small"
            and defect["area_ratio"] <= SMALL_SCRATCH_MAX_AREA
            and defect["angle"] in ("bottom", "left", "right", "back")
            for defect in defects
        )
    )

    if count == 0:
        percent = 98
    elif has_front_crack:
        # Vỡ/nứt kính màn hình trước là hư hại nặng, cần thay kính/màn
        percent = max(20, min(48, round(48 - weighted_area * 100)))
    elif severe:
        percent = max(20, min(59, round(59 - weighted_area * 100)))
    elif any(defect["class"] in ("scratch_large", "dent") for defect in defects) or count >= 3 or total_area >= 0.025:
        percent = max(60, min(79, round(79 - weighted_count * 2 - weighted_area * 100)))
    elif tiny_side_scratches:
        percent = max(80, min(94, round(94 - weighted_area * 200)))
    else:
        percent = max(60, min(79, round(79 - weighted_count * 2 - weighted_area * 100)))

    return {
        "overall_condition_percent": percent,
        "condition_label": label_for_percent(percent),
        "defect_count": count,
        "total_defect_area_percent": round(total_area * 100, 2),
        "angle_weighted_score": True,
    }