"""Tests for phone crack detection on wood background and condition score cap."""

import unittest
from io import BytesIO
import cv2
import numpy as np
from PIL import Image
from fastapi.testclient import TestClient

from yolo_service import app, find_phone_roi, detect_glass_cracks_and_scratches


class PhoneCrackDetectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    @staticmethod
    def _create_cracked_phone_image_bytes() -> bytes:
        # 1. Wood background
        img = np.full((1200, 900, 3), (120, 160, 200), dtype=np.uint8)
        for y in range(0, 1200, 20):
            cv2.line(img, (0, y), (900, y), (100, 140, 180), 1)

        # 2. Dark phone in center (200, 150) to (700, 1050)
        cv2.rectangle(img, (200, 150), (700, 1050), (25, 25, 30), -1)

        # 3. Spiderweb cracks across the glass screen
        center = (450, 600)
        branch_pts = [(300, 420), (620, 380), (320, 780), (640, 820), (240, 560), (660, 620)]
        for pt in branch_pts:
            cv2.line(img, center, pt, (230, 235, 240), 2)
            cv2.line(img, pt, (pt[0] + 40, pt[1] - 30), (200, 210, 220), 1)
            cv2.line(img, pt, (pt[0] - 35, pt[1] + 35), (200, 210, 220), 1)

        pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        buf = BytesIO()
        pil_img.save(buf, format="JPEG")
        return buf.getvalue()

    @staticmethod
    def _create_clean_phone_image_bytes() -> bytes:
        img = np.full((1200, 900, 3), (120, 160, 200), dtype=np.uint8)
        for y in range(0, 1200, 20):
            cv2.line(img, (0, y), (900, y), (100, 140, 180), 1)
        cv2.rectangle(img, (200, 150), (700, 1050), (25, 25, 30), -1)
        pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
        buf = BytesIO()
        pil_img.save(buf, format="JPEG")
        return buf.getvalue()

    def test_find_phone_roi_on_wood(self):
        img = np.full((1200, 900, 3), (120, 160, 200), dtype=np.uint8)
        cv2.rectangle(img, (200, 150), (700, 1050), (25, 25, 30), -1)
        roi = find_phone_roi(img)
        self.assertIsNotNone(roi)
        # Should tightly enclose the phone (around 200, 150, 700, 1050)
        self.assertAlmostEqual(roi[0], 200, delta=25)
        self.assertAlmostEqual(roi[1], 150, delta=25)
        self.assertAlmostEqual(roi[2], 700, delta=25)
        self.assertAlmostEqual(roi[3], 1050, delta=25)

    def test_analyze_detects_cracked_phone_and_caps_condition(self):
        cracked_front = self._create_cracked_phone_image_bytes()
        clean_back = self._create_clean_phone_image_bytes()

        files = {
            "front": ("front.jpg", cracked_front, "image/jpeg"),
            "back": ("back.jpg", clean_back, "image/jpeg"),
        }
        data = {"category": "Điện thoại"}

        response = self.client.post("/analyze", files=files, data=data)
        self.assertEqual(response.status_code, 200)
        res_json = response.json()

        # Must detect crack
        self.assertGreater(res_json["defect_count"], 0)
        crack_defects = [d for d in res_json["defects"] if d["class"] == "crack"]
        self.assertGreaterEqual(len(crack_defects), 1)

        # Condition must be <= 48% ("Cũ") due to front screen crack
        self.assertLessEqual(res_json["overall_condition_percent"], 48)
        self.assertEqual(res_json["condition_label"], "Cũ")

    def test_clean_phone_gets_like_new(self):
        clean_front = self._create_clean_phone_image_bytes()
        clean_back = self._create_clean_phone_image_bytes()

        files = {
            "front": ("front.jpg", clean_front, "image/jpeg"),
            "back": ("back.jpg", clean_back, "image/jpeg"),
        }
        data = {"category": "Điện thoại"}

        response = self.client.post("/analyze", files=files, data=data)
        self.assertEqual(response.status_code, 200)
        res_json = response.json()

        self.assertEqual(res_json["overall_condition_percent"], 98)
        self.assertEqual(res_json["condition_label"], "Như mới")


if __name__ == "__main__":
    unittest.main()
