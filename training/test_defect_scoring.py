import unittest

from defect_scoring import score_defects


class DefectScoringTests(unittest.TestCase):
    def test_no_detected_boxes_means_like_new(self):
        result = score_defects([])

        self.assertEqual(result["overall_condition_percent"], 98)
        self.assertEqual(result["condition_label"], "Như mới")

    def test_one_or_two_small_side_scratches_mean_good(self):
        result = score_defects([
            {"class": "scratch_small", "angle": "bottom", "area_ratio": 0.002},
            {"class": "scratch_small", "angle": "right", "area_ratio": 0.003},
        ])

        self.assertGreaterEqual(result["overall_condition_percent"], 80)
        self.assertLessEqual(result["overall_condition_percent"], 94)
        self.assertEqual(result["condition_label"], "Rất tốt")

    def test_multiple_or_dented_defects_mean_fair(self):
        result = score_defects([
            {"class": "scratch_small", "angle": "front", "area_ratio": 0.004},
            {"class": "scratch_small", "angle": "back", "area_ratio": 0.004},
            {"class": "dent", "angle": "left", "area_ratio": 0.01},
        ])

        self.assertGreaterEqual(result["overall_condition_percent"], 60)
        self.assertLessEqual(result["overall_condition_percent"], 79)
        self.assertEqual(result["condition_label"], "Khá")

    def test_large_crack_means_worn(self):
        result = score_defects([
            {"class": "crack", "angle": "front", "area_ratio": 0.08},
        ])

        self.assertLess(result["overall_condition_percent"], 60)
        self.assertEqual(result["condition_label"], "Cũ")


if __name__ == "__main__":
    unittest.main()