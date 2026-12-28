"""
VisionMate Flask API Server

Endpoints:
- GET  /health    : Backend health, model load status, and optional VLM config status.
- POST /detect    : YOLO11n object detection only.
- POST /read-text : EasyOCR text recognition only.
- POST /analyze   : Combined object detection, OCR, and inferred scene description.
"""

from __future__ import annotations

import base64
import logging
import os
import time
from datetime import datetime, timezone
from typing import Any

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

load_dotenv()

from detection import (
    decode_image_bytes,
    detect_objects,
    get_active_classes,
    get_default_world_classes,
    get_detector_status,
    load_model as preload_yolo,
    update_world_classes,
)
from ocr import (
    extract_text,
    get_ocr_status,
    load_reader as preload_ocr,
)
from scene import describe_scene, is_vlm_configured

APP_VERSION = "1.0.0"
STARTED_AT = time.time()

SAFETY_DISCLAIMER = (
    "VisionMate provides assistive visual hints only. Horizontal positions (left, center, right) "
    "do not measure actual distance. VisionMate does not guarantee obstacle avoidance and is not "
    "a replacement for a white cane, guide dog, or orientation and mobility training."
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("visionmate")

app = Flask(__name__)

max_upload_mb = int(os.getenv("MAX_UPLOAD_MB", "12"))
app.config["MAX_CONTENT_LENGTH"] = max_upload_mb * 1024 * 1024

cors_origins_raw = os.getenv("CORS_ORIGINS", "*").strip()
if cors_origins_raw == "*":
    CORS(app, resources={r"/*": {"origins": "*"}})
else:
    allowed_origins = [o.strip() for o in cors_origins_raw.split(",") if o.strip()]
    CORS(app, resources={r"/*": {"origins": allowed_origins}})


def _parse_bool(value: Any, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    return str(value).strip().lower() in ("1", "true", "yes", "on")


def _parse_optional_float(value: Any) -> float | None:
    if value is None or str(value).strip() == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        raise ValueError(f"Expected a numeric value, got '{value}'.")


def _parse_int(value: Any, default: int) -> int:
    if value is None or str(value).strip() == "":
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        raise ValueError(f"Expected an integer value, got '{value}'.")


def _extract_request_params() -> tuple[bytes, dict[str, Any]]:
    """
    Extract image bytes and parameters from either:
    - multipart/form-data (file field 'image' or 'file')
    - application/json (base64 string or data URL in 'image')
    """
    if request.files:
        file_obj = request.files.get("image") or request.files.get("file")
        if file_obj is None:
            raise ValueError("Missing image file field. Upload under key 'image' or 'file'.")
        image_bytes = file_obj.read()
        if not image_bytes:
            raise ValueError("Uploaded image file is empty.")
        params = dict(request.form)
        return image_bytes, params

    if request.is_json:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            raise ValueError("Invalid JSON request body.")
        raw_image = payload.get("image")
        if not raw_image or not isinstance(raw_image, str):
            raise ValueError("Missing base64 'image' field in JSON body.")
        b64_data = raw_image.strip()
        if "," in b64_data and b64_data.lower().startswith("data:"):
            b64_data = b64_data.split(",", 1)[1]
        try:
            image_bytes = base64.b64decode(b64_data, validate=True)
        except Exception:
            raise ValueError("Invalid base64 image data.")
        if not image_bytes:
            raise ValueError("Decoded base64 image is empty.")
        return image_bytes, payload

    raise ValueError(
        "Unsupported request format. Send multipart/form-data with 'image' file "
        "or application/json with base64 'image'."
    )


@app.errorhandler(413)
def handle_payload_too_large(_err):
    return (
        jsonify(
            {
                "ok": False,
                "error": f"Image file is too large. Maximum allowed size is {max_upload_mb} MB.",
            }
        ),
        413,
    )


@app.errorhandler(HTTPException)
def handle_http_exception(err: HTTPException):
    return (
        jsonify(
            {
                "ok": False,
                "error": err.description or err.name,
            }
        ),
        err.code or 500,
    )


@app.errorhandler(Exception)
def handle_unexpected_exception(err: Exception):
    logger.exception("Unhandled server error: %s", err)
    return (
        jsonify(
            {
                "ok": False,
                "error": "An internal server error occurred while processing the request.",
                "details": str(err) if app.debug else None,
            }
        ),
        500,
    )


@app.route("/health", methods=["GET"])
def health():
    vlm_status = is_vlm_configured()
    return jsonify(
        {
            "ok": True,
            "status": "healthy",
            "service": "VisionMate Backend",
            "version": APP_VERSION,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "uptime_seconds": round(time.time() - STARTED_AT, 1),
            "models": {
                "yolo": get_detector_status(),
                "ocr": get_ocr_status(),
            },
            "vlm": vlm_status,
            "safety_note": SAFETY_DISCLAIMER,
        }
    )


@app.route("/classes", methods=["GET", "POST"])
def classes_endpoint():
    """Inspect or update YOLO-World open-vocabulary object classes."""
    if request.method == "GET":
        status = get_detector_status()
        return jsonify(
            {
                "ok": True,
                "open_vocabulary": status.get("open_vocabulary", False),
                "model": status.get("model_name"),
                "classes": get_active_classes() or get_default_world_classes(),
            }
        )

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or "classes" not in payload:
        return (
            jsonify(
                {
                    "ok": False,
                    "error": "Send JSON body with 'classes' (comma-separated string or list of strings).",
                }
            ),
            400,
        )

    try:
        result = update_world_classes(payload["classes"])
        return jsonify({"ok": True, **result})
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400
    except Exception as exc:
        logger.exception("Failed to update classes: %s", exc)
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.route("/detect", methods=["POST"])
def detect_endpoint():
    total_start = time.perf_counter()
    try:
        image_bytes, params = _extract_request_params()
        confidence = _parse_optional_float(params.get("confidence"))
        max_detections = _parse_int(params.get("max_detections"), 20)
        precision = str(params.get("precision", "")).strip() or None
        image_bgr = decode_image_bytes(image_bytes)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    try:
        detection_result = detect_objects(
            image_bgr,
            confidence=confidence,
            max_detections=max_detections,
            precision=precision,
        )
    except Exception as exc:
        logger.exception("Object detection failed: %s", exc)
        return (
            jsonify(
                {
                    "ok": False,
                    "error": f"Object detection failed: {exc}",
                }
            ),
            500,
        )

    total_ms = round((time.perf_counter() - total_start) * 1000, 1)
    return jsonify(
        {
            "ok": True,
            "mode": "detect",
            **detection_result,
            "spoken_summary": detection_result["summary"],
            "total_ms": total_ms,
            "safety_note": SAFETY_DISCLAIMER,
        }
    )


@app.route("/read-text", methods=["POST"])
def read_text_endpoint():
    total_start = time.perf_counter()
    try:
        image_bytes, params = _extract_request_params()
        confidence = _parse_optional_float(
            params.get("ocr_confidence", params.get("confidence"))
        )
        image_bgr = decode_image_bytes(image_bytes)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    try:
        ocr_result = extract_text(image_bgr, confidence=confidence)
    except Exception as exc:
        logger.exception("OCR failed: %s", exc)
        return (
            jsonify(
                {
                    "ok": False,
                    "error": f"Text recognition failed: {exc}",
                }
            ),
            500,
        )

    spoken = (
        ocr_result["text"]
        if ocr_result["has_text"]
        else "No readable text was detected in this image."
    )
    total_ms = round((time.perf_counter() - total_start) * 1000, 1)

    return jsonify(
        {
            "ok": True,
            "mode": "read-text",
            **ocr_result,
            "spoken_summary": spoken,
            "total_ms": total_ms,
            "safety_note": SAFETY_DISCLAIMER,
        }
    )


@app.route("/analyze", methods=["POST"])
def analyze_endpoint():
    total_start = time.perf_counter()
    try:
        image_bytes, params = _extract_request_params()
        confidence = _parse_optional_float(params.get("confidence"))
        ocr_confidence = _parse_optional_float(params.get("ocr_confidence"))
        max_detections = _parse_int(params.get("max_detections"), 20)
        precision = str(params.get("precision", "")).strip() or None
        include_ocr = _parse_bool(params.get("include_ocr"), True)
        include_scene = _parse_bool(params.get("include_scene"), True)
        use_vlm = _parse_bool(params.get("use_vlm"), False)
        image_bgr = decode_image_bytes(image_bytes)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400

    try:
        detection_result = detect_objects(
            image_bgr,
            confidence=confidence,
            max_detections=max_detections,
            precision=precision,
        )
    except Exception as exc:
        logger.exception("Analyze - detection failed: %s", exc)
        return (
            jsonify({"ok": False, "error": f"Object detection failed during analysis: {exc}"}),
            500,
        )

    ocr_result = None
    ocr_error = None
    if include_ocr:
        try:
            ocr_result = extract_text(image_bgr, confidence=ocr_confidence)
        except Exception as exc:
            logger.exception("Analyze - OCR failed: %s", exc)
            ocr_error = str(exc)
            ocr_result = {
                "text": "",
                "lines": [],
                "has_text": False,
                "line_count": 0,
                "word_count": 0,
                "error": ocr_error,
            }

    scene_result = None
    if include_scene:
        scene_result = describe_scene(
            image_bgr=image_bgr,
            objects=detection_result["objects"],
            ocr_result=ocr_result,
            use_vlm=use_vlm,
        )

    if scene_result and scene_result.get("description"):
        spoken_summary = scene_result["description"]
    else:
        spoken_summary = detection_result["summary"]
        if ocr_result and ocr_result.get("has_text"):
            spoken_summary += f' Detected text: "{ocr_result["text"]}".'

    total_ms = round((time.perf_counter() - total_start) * 1000, 1)

    return jsonify(
        {
            "ok": True,
            "mode": "analyze",
            "objects": detection_result["objects"],
            "object_count": detection_result["count"],
            "detection_summary": detection_result["summary"],
            "detection_inference_ms": detection_result["inference_ms"],
            "ocr": ocr_result,
            "scene_description": scene_result,
            "spoken_summary": spoken_summary,
            "image_size": detection_result["image_size"],
            "position_note": detection_result["position_note"],
            "total_ms": total_ms,
            "safety_note": SAFETY_DISCLAIMER,
        }
    )


def _maybe_preload_models() -> None:
    if _parse_bool(os.getenv("PRELOAD_MODELS"), False):
        logger.info("Preloading YOLO11n model...")
        try:
            preload_yolo()
            logger.info("YOLO11n loaded.")
        except Exception as exc:
            logger.warning("Could not preload YOLO11n: %s", exc)

        logger.info("Preloading EasyOCR reader...")
        try:
            preload_ocr()
            logger.info("EasyOCR loaded.")
        except Exception as exc:
            logger.warning("Could not preload EasyOCR: %s", exc)


if __name__ == "__main__":
    _maybe_preload_models()
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "5000"))
    debug = _parse_bool(os.getenv("DEBUG"), False)
    ssl_cert = os.getenv("SSL_CERT", "").strip()
    ssl_key = os.getenv("SSL_KEY", "").strip()
    ssl_ctx = (ssl_cert, ssl_key) if (ssl_cert and ssl_key) else None

    proto = "https" if ssl_ctx else "http"
    logger.info("Starting VisionMate API on %s://%s:%d (debug=%s)", proto, host, port, debug)
    app.run(host=host, port=port, debug=debug, threaded=True, ssl_context=ssl_ctx)
