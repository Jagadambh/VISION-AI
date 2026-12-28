"""
OCR module for VisionMate using EasyOCR and OpenCV.

Features:
- Thread-safe, load-once singleton EasyOCR reader.
- Gentle image optimization for printed books, newspapers, signs, labels, and screens.
- Reading-order sorting (top-to-bottom rows, left-to-right within each row).
- Frame position metadata (left / center / right) for each detected text line.
"""

from __future__ import annotations

import os
import threading
import time
from typing import Any

import cv2
import numpy as np

from detection import get_horizontal_position, resize_for_inference

_reader_lock = threading.Lock()
_inference_lock = threading.Lock()
_reader = None
_ocr_state: dict[str, Any] = {
    "loaded": False,
    "loading": False,
    "error": None,
    "languages": [lang.strip() for lang in os.getenv("OCR_LANGUAGES", "en").split(",") if lang.strip()] or ["en"],
    "load_time_ms": None,
    "gpu": False,
}


def get_ocr_status() -> dict[str, Any]:
    return dict(_ocr_state)


def _should_use_gpu() -> bool:
    env_val = os.getenv("OCR_USE_GPU", "auto").strip().lower()
    if env_val in ("true", "1", "yes"):
        return True
    if env_val in ("false", "0", "no"):
        return False
    try:
        import torch

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def load_reader(force: bool = False):
    """Initialize EasyOCR Reader once in a thread-safe manner."""
    global _reader
    if _reader is not None and not force:
        return _reader

    with _reader_lock:
        if _reader is not None and not force:
            return _reader

        languages = [
            lang.strip()
            for lang in os.getenv("OCR_LANGUAGES", "en").split(",")
            if lang.strip()
        ] or ["en"]
        use_gpu = _should_use_gpu()

        _ocr_state.update(
            {
                "loading": True,
                "error": None,
                "languages": languages,
                "gpu": use_gpu,
            }
        )
        start = time.perf_counter()
        try:
            import easyocr

            reader = easyocr.Reader(languages, gpu=use_gpu, verbose=False)
            _reader = reader
            elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
            _ocr_state.update(
                {
                    "loaded": True,
                    "loading": False,
                    "error": None,
                    "load_time_ms": elapsed_ms,
                }
            )
            return _reader
        except Exception as exc:
            _ocr_state.update(
                {
                    "loaded": False,
                    "loading": False,
                    "error": str(exc),
                }
            )
            raise


def _preprocess_for_ocr(image_bgr: np.ndarray, max_dim: int) -> tuple[np.ndarray, float]:
    """
    Prepare an image for OCR:
    - Downscale oversized images for speed while preserving readability.
    - Gently upscale small captures so fine label/book text is clearer.
    - Boost contrast on dim or low-contrast scenes and lightly sharpen edges.
    """
    height, width = image_bgr.shape[:2]
    largest = max(height, width)
    if 0 < largest < 720:
        scale = min(1.6, 960.0 / float(largest))
        new_w = max(1, int(round(width * scale)))
        new_h = max(1, int(round(height * scale)))
        resized = cv2.resize(image_bgr, (new_w, new_h), interpolation=cv2.INTER_CUBIC)
    else:
        resized, scale = resize_for_inference(image_bgr, max_dim)

    gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
    std_dev = float(np.std(gray))
    mean_val = float(np.mean(gray))

    if std_dev < 42.0 or mean_val < 90.0:
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        enhanced = clahe.apply(gray)
        blurred = cv2.GaussianBlur(enhanced, (0, 0), sigmaX=1.0)
        sharpened = cv2.addWeighted(enhanced, 1.3, blurred, -0.3, 0)
        return sharpened, scale

    # EasyOCR handles RGB cleanly
    rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)
    return rgb, scale


def _sort_reading_order(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group text boxes into horizontal rows and sort top-to-bottom, left-to-right."""
    if len(items) <= 1:
        return items

    # Sort primarily by top y coordinate
    items_sorted = sorted(items, key=lambda x: (x["bbox"][1], x["bbox"][0]))

    rows: list[list[dict[str, Any]]] = []
    for item in items_sorted:
        x1, y1, x2, y2 = item["bbox"]
        cy = (y1 + y2) / 2.0
        h = max(1.0, y2 - y1)

        placed = False
        for row in rows:
            ref = row[0]
            ref_cy = (ref["bbox"][1] + ref["bbox"][3]) / 2.0
            ref_h = max(1.0, ref["bbox"][3] - ref["bbox"][1])
            tolerance = max(h, ref_h) * 0.6
            if abs(cy - ref_cy) <= tolerance:
                row.append(item)
                placed = True
                break
        if not placed:
            rows.append([item])

    ordered: list[dict[str, Any]] = []
    for row in rows:
        row.sort(key=lambda x: x["bbox"][0])
        ordered.extend(row)
    return ordered


def _join_reading_text(lines: list[dict[str, Any]]) -> str:
    """Join OCR blocks into clean spoken text."""
    if not lines:
        return ""
    cleaned_parts = [line["text"].strip() for line in lines if line["text"].strip()]
    return " ".join(cleaned_parts)


def extract_text(
    image_bgr: np.ndarray,
    confidence: float | None = None,
) -> dict[str, Any]:
    """
    Run EasyOCR text recognition on an OpenCV BGR image.

    Returns structured JSON with recognized full text, per-block lines,
    normalized bounding boxes, and timing metadata.
    """
    if image_bgr is None or image_bgr.size == 0:
        raise ValueError("Invalid empty image array.")

    default_conf = float(os.getenv("DEFAULT_OCR_CONFIDENCE", "0.30"))
    conf_thresh = default_conf if confidence is None else float(confidence)
    conf_thresh = max(0.05, min(0.95, conf_thresh))
    max_dim = int(os.getenv("MAX_OCR_IMAGE_DIM", "1400"))

    orig_h, orig_w = image_bgr.shape[:2]
    processed, scale = _preprocess_for_ocr(image_bgr, max_dim)
    inv_scale = 1.0 / scale if scale > 0 else 1.0

    reader = load_reader()
    start = time.perf_counter()

    with _inference_lock:
        raw_results = reader.readtext(processed, detail=1, paragraph=False)

    inference_ms = round((time.perf_counter() - start) * 1000, 1)

    lines: list[dict[str, Any]] = []
    for entry in raw_results:
        if len(entry) < 3:
            continue
        quad, text, conf = entry[0], str(entry[1]).strip(), float(entry[2])
        if not text or conf < conf_thresh:
            continue

        xs = [float(pt[0]) * inv_scale for pt in quad]
        ys = [float(pt[1]) * inv_scale for pt in quad]
        x1 = max(0.0, min(float(orig_w), min(xs)))
        y1 = max(0.0, min(float(orig_h), min(ys)))
        x2 = max(0.0, min(float(orig_w), max(xs)))
        y2 = max(0.0, min(float(orig_h), max(ys)))

        cx_ratio = ((x1 + x2) / 2.0) / float(orig_w)
        position, pos_phrase = get_horizontal_position(cx_ratio)

        lines.append(
            {
                "text": text,
                "confidence": round(conf, 3),
                "position": position,
                "position_phrase": pos_phrase,
                "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                "normalized_bbox": [
                    round(x1 / orig_w, 4),
                    round(y1 / orig_h, 4),
                    round(x2 / orig_w, 4),
                    round(y2 / orig_h, 4),
                ],
            }
        )

    lines = _sort_reading_order(lines)
    full_text = _join_reading_text(lines)
    word_count = len(full_text.split()) if full_text else 0

    return {
        "text": full_text,
        "lines": lines,
        "has_text": bool(full_text),
        "line_count": len(lines),
        "word_count": word_count,
        "confidence_threshold": conf_thresh,
        "languages": _ocr_state["languages"],
        "image_size": {"width": orig_w, "height": orig_h},
        "inference_ms": inference_ms,
    }
