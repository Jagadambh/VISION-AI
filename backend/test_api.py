"""
Automated smoke & contract tests for VisionMate Flask backend.

Run with:
    python test_api.py
"""

from __future__ import annotations

import base64
import io
import sys
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageDraw

import app as vm_app
import detection
import scene


def make_test_image_bytes(fmt: str = "JPEG") -> bytes:
    img = Image.new("RGB", (640, 480), color=(240, 244, 248))
    draw = ImageDraw.Draw(img)
    draw.rectangle([420, 180, 590, 430], fill=(90, 60, 40))
    draw.rectangle([200, 220, 400, 400], fill=(60, 100, 150))
    draw.text((220, 60), "EXIT", fill=(10, 10, 10))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


class TestDetectionHelpers(unittest.TestCase):
    def test_horizontal_positions(self):
        self.assertEqual(detection.get_horizontal_position(0.15), ("left", "on your left"))
        self.assertEqual(detection.get_horizontal_position(0.50), ("center", "in front of you"))
        self.assertEqual(detection.get_horizontal_position(0.85), ("right", "on your right"))

    def test_sentence_formatting(self):
        self.assertEqual(
            detection.format_object_sentence("chair", "on your right", 1),
            "A chair is on your right.",
        )
        self.assertEqual(
            detection.format_object_sentence("apple", "in front of you", 1),
            "An apple is in front of you.",
        )
        self.assertEqual(
            detection.format_object_sentence("person", "on your left", 2),
            "Two people are on your left.",
        )

    def test_local_scene_description(self):
        objects = [
            {"label": "chair", "position": "right", "position_phrase": "on your right"},
            {"label": "dining table", "position": "center", "position_phrase": "in front of you"},
            {"label": "person", "position": "left", "position_phrase": "on your left"},
        ]
        ocr_mock = {"has_text": True, "text": "Open 9 AM"}
        res = scene.build_local_scene_description(objects, ocr_mock)
        self.assertTrue(res["is_inferred"])
        self.assertEqual(res["source"], "local_rule_based")
        self.assertIn("table", res["description"])
        self.assertIn("chair", res["description"])
        self.assertIn("person", res["description"])
        self.assertIn("Open 9 AM", res["description"])

    def test_decode_image_bytes(self):
        raw = make_test_image_bytes("PNG")
        arr = detection.decode_image_bytes(raw)
        self.assertEqual(arr.shape[:2], (480, 640))

    def test_world_classes_helpers(self):
        parsed = detection.parse_class_list(" Plate, cup , PLATE , Mug ")
        self.assertEqual(parsed, ["plate", "cup", "mug"])
        self.assertIn("plate", detection.DEFAULT_WORLD_CLASSES)
        self.assertIn("cup", detection.DEFAULT_WORLD_CLASSES)
        self.assertIn("door", detection.DEFAULT_WORLD_CLASSES)
        self.assertTrue(detection.is_open_vocabulary_model("yolov8s-worldv2.pt"))
        self.assertFalse(detection.is_open_vocabulary_model("yolo11s.pt"))


class TestFlaskEndpoints(unittest.TestCase):
    def setUp(self):
        vm_app.app.config["TESTING"] = True
        self.client = vm_app.app.test_client()
        self.img_bytes = make_test_image_bytes("JPEG")

    def test_health(self):
        resp = self.client.get("/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["status"], "healthy")
        self.assertIn("models", data)
        self.assertIn("yolo", data["models"])
        self.assertIn("ocr", data["models"])
        self.assertIn("vlm", data)

    def test_invalid_inputs_return_400(self):
        self.assertEqual(self.client.post("/detect").status_code, 400)
        self.assertEqual(self.client.post("/read-text").status_code, 400)
        self.assertEqual(self.client.post("/analyze").status_code, 400)

        bad_b64 = self.client.post("/detect", json={"image": "not-valid-base64!!!"})
        self.assertEqual(bad_b64.status_code, 400)
        self.assertFalse(bad_b64.get_json()["ok"])

        bad_img = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(b"not an image"), "bad.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(bad_img.status_code, 400)

    def test_not_found_returns_json(self):
        resp = self.client.get("/does-not-exist")
        self.assertEqual(resp.status_code, 404)
        self.assertFalse(resp.get_json()["ok"])

    @patch("app.detect_objects")
    def test_detect_multipart_and_base64(self, mock_detect):
        mock_detect.return_value = {
            "objects": [
                {
                    "label": "chair",
                    "display_label": "chair",
                    "confidence": 0.91,
                    "position": "right",
                    "position_phrase": "on your right",
                    "vertical_position": "middle",
                    "bbox": [420, 180, 590, 430],
                    "normalized_bbox": [0.6563, 0.375, 0.9219, 0.8958],
                    "area_ratio": 0.138,
                    "sentence": "A chair is on your right.",
                }
            ],
            "summary": "A chair is on your right.",
            "count": 1,
            "confidence_threshold": 0.35,
            "model": "yolo11n.pt",
            "image_size": {"width": 640, "height": 480},
            "inference_ms": 25.0,
            "position_note": "Frame position only.",
        }

        resp = self.client.post(
            "/detect",
            data={"image": (io.BytesIO(self.img_bytes), "frame.jpg"), "confidence": "0.4"},
            content_type="multipart/form-data",
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["spoken_summary"], "A chair is on your right.")

        b64 = base64.b64encode(self.img_bytes).decode("ascii")
        resp2 = self.client.post(
            "/detect",
            json={"image": f"data:image/jpeg;base64,{b64}", "confidence": 0.45},
        )
        self.assertEqual(resp2.status_code, 200)
        self.assertTrue(resp2.get_json()["ok"])

    @patch("app.extract_text")
    def test_read_text_endpoint(self, mock_ocr):
        mock_ocr.return_value = {
            "text": "EXIT",
            "lines": [
                {
                    "text": "EXIT",
                    "confidence": 0.96,
                    "position": "center",
                    "position_phrase": "in front of you",
                    "bbox": [220, 60, 290, 90],
                    "normalized_bbox": [0.34, 0.12, 0.45, 0.19],
                }
            ],
            "has_text": True,
            "line_count": 1,
            "word_count": 1,
            "inference_ms": 140.0,
        }
        resp = self.client.post(
            "/read-text",
            data={"image": (io.BytesIO(self.img_bytes), "sign.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["text"], "EXIT")
        self.assertEqual(data["spoken_summary"], "EXIT")

    @patch("app.extract_text")
    @patch("app.detect_objects")
    def test_analyze_endpoint(self, mock_detect, mock_ocr):
        mock_detect.return_value = {
            "objects": [
                {
                    "label": "chair",
                    "display_label": "chair",
                    "confidence": 0.88,
                    "position": "right",
                    "position_phrase": "on your right",
                    "vertical_position": "middle",
                    "bbox": [420, 180, 590, 430],
                    "normalized_bbox": [0.656, 0.375, 0.922, 0.896],
                    "area_ratio": 0.14,
                    "sentence": "A chair is on your right.",
                }
            ],
            "summary": "A chair is on your right.",
            "count": 1,
            "image_size": {"width": 640, "height": 480},
            "inference_ms": 22.0,
            "position_note": "Frame position only.",
        }
        mock_ocr.return_value = {
            "text": "EXIT",
            "lines": [],
            "has_text": True,
            "line_count": 1,
            "word_count": 1,
            "inference_ms": 120.0,
        }
        resp = self.client.post(
            "/analyze",
            data={"image": (io.BytesIO(self.img_bytes), "scene.jpg")},
            content_type="multipart/form-data",
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data["ok"])
        self.assertEqual(data["object_count"], 1)
        self.assertTrue(data["ocr"]["has_text"])
        self.assertTrue(data["scene_description"]["is_inferred"])
        self.assertIn("chair", data["spoken_summary"])
        self.assertIn("EXIT", data["spoken_summary"])


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__])
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
