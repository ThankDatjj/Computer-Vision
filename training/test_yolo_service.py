"""Unit and integration tests for the YOLO condition inference service."""

import unittest
from io import BytesIO
from PIL import Image
from fastapi.testclient import TestClient

from yolo_service import app


class YoloServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    @staticmethod
    def _create_image_bytes(color=(200, 200, 200)) -> bytes:
        buf = BytesIO()
        img = Image.new("RGB", (640, 640), color=color)
        img.save(buf, format="JPEG")
        return buf.getvalue()

    def test_analyze_endpoint_success(self):
        dummy_image = self._create_image_bytes()
        files = {
            "front": ("front.jpg", dummy_image, "image/jpeg"),
            "back": ("back.jpg", dummy_image, "image/jpeg"),
            "left": ("left.jpg", dummy_image, "image/jpeg"),
            "right": ("right.jpg", dummy_image, "image/jpeg"),
            "top": ("top.jpg", dummy_image, "image/jpeg"),
            "bottom": ("bottom.jpg", dummy_image, "image/jpeg"),
        }

        response = self.client.post("/analyze", files=files)
        self.assertEqual(response.status_code, 200)

        data = response.json()
        self.assertIn("overall_condition_percent", data)
        self.assertIn("condition_label", data)
        self.assertIn("defect_count", data)
        self.assertIn("detections_by_angle", data)
        self.assertIn("side_notes", data)
        self.assertEqual(data["overall_condition_percent"], 98)
        self.assertEqual(data["condition_label"], "Như mới")
        self.assertEqual(data["defect_count"], 0)

    def test_health_endpoint(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data.get("status"), "ok")
        self.assertIn("model_ready", data)

    def test_missing_angle_file_raises_validation_error(self):
        dummy_image = self._create_image_bytes()
        files = {
            "front": ("front.jpg", dummy_image, "image/jpeg"),
            # missing back, left, right, top, bottom
        }

        response = self.client.post("/analyze", files=files)
        self.assertEqual(response.status_code, 422)

    def test_hand_mask_filters_finger_defect_box(self):
        import numpy as np
        from yolo_service import is_valid_defect_box

        # Giả lập hand_mask: vùng ngón tay tại x: 100..200, y: 100..200
        hand_mask = np.zeros((640, 640), dtype=np.uint8)
        hand_mask[100:200, 100:200] = 255

        # Bounding box rơi đúng vào vùng ngón tay -> phải bị loại bỏ
        finger_box = [110, 110, 150, 150]
        self.assertFalse(
            is_valid_defect_box(finger_box, 640, 640, product_bounds=(50, 50, 500, 500), hand_mask=hand_mask)
        )

        # Bounding box trên sản phẩm không chạm ngón tay -> hợp lệ
        valid_product_box = [300, 300, 350, 350]
        self.assertTrue(
            is_valid_defect_box(valid_product_box, 640, 640, product_bounds=(50, 50, 500, 500), hand_mask=hand_mask)
        )

    def test_hairline_scratch_on_phone_screen_is_preserved(self):
        from yolo_service import is_valid_defect_box

        # Vết xước tóc mảnh trên màn hình điện thoại: rộng 2px, dài 60px (aspect ratio 1:30)
        hairline_scratch = [250, 200, 252, 260]
        self.assertTrue(
            is_valid_defect_box(
                hairline_scratch,
                image_width=1080,
                image_height=1920,
                product_bounds=(100, 100, 980, 1820),
                is_phone_screen=True,
            )
        )

    def test_analyze_with_phone_category(self):
        dummy_image = self._create_image_bytes()
        files = {
            "front": ("front.jpg", dummy_image, "image/jpeg"),
            "back": ("back.jpg", dummy_image, "image/jpeg"),
        }
        data = {"category": "Điện thoại"}
        response = self.client.post("/analyze", files=files, data=data)
        self.assertEqual(response.status_code, 200)
        res_json = response.json()
        self.assertIn("overall_condition_percent", res_json)
        self.assertEqual(res_json["overall_condition_percent"], 98)


if __name__ == "__main__":
    unittest.main()
