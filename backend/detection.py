"""
Object detection module for VisionMate using Ultralytics YOLO11n and OpenCV.

Features:
- Thread-safe, load-once singleton model initialization.
- EXIF-aware image decoding with size optimization.
- Horizontal frame position calculation (left / center / right).
- Natural spoken sentence generation with proper articles and plurals.
- Does NOT claim distance or guaranteed obstacle avoidance.
"""

from __future__ import annotations

import io
import os
import threading
import time
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageOps

_model_lock = threading.Lock()
_inference_lock = threading.Lock()
_model = None
_is_world_model = False
_active_classes: list[str] = []
_model_state: dict[str, Any] = {
    "loaded": False,
    "loading": False,
    "error": None,
    "model_name": os.getenv("YOLO_MODEL", "yolov8s-worldv2.pt"),
    "load_time_ms": None,
    "device": "cpu",
    "open_vocabulary": False,
    "class_count": 0,
}

# Curated everyday assistive vocabulary for YOLO-World (pretrained on millions of image-text pairs:
# Objects365 + GoldG + CC3M). Explicitly includes items missing from COCO such as plate, mug, door, keys, pen.
DEFAULT_WORLD_CLASSES: list[str] = [
    "person",
    "dog",
    "cat",
    "cup",
    "mug",
    "plate",
    "bowl",
    "glass",
    "bottle",
    "spoon",
    "fork",
    "knife",
    "kettle",
    "pan",
    "chair",
    "table",
    "couch",
    "bed",
    "pillow",
    "door",
    "door handle",
    "window",
    "stairs",
    "cabinet",
    "shelf",
    "mirror",
    "trash can",
    "lamp",
    "fan",
    "light switch",
    "clock",
    "laptop",
    "computer monitor",
    "keyboard",
    "computer mouse",
    "phone",
    "charger",
    "headphones",
    "remote",
    "tv",
    "book",
    "notebook",
    "pen",
    "pencil",
    "wallet",
    "keys",
    "glasses",
    "sunglasses",
    "watch",
    "backpack",
    "bag",
    "shoes",
    "jacket",
    "hat",
    "umbrella",
    "towel",
    "toothbrush",
    "medicine bottle",
    "box",
    "paper",
    "car",
    "bus",
    "truck",
    "motorcycle",
    "bicycle",
    "traffic light",
    "stop sign",
    "bench",
]


def parse_class_list(raw: str | list[str] | None) -> list[str]:
    """Parse a comma-separated string or list of object labels into a clean unique list."""
    if not raw:
        return []
    items = raw.split(",") if isinstance(raw, str) else list(raw)
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in items:
        label = str(item).strip().lower()
        if label and label not in seen:
            seen.add(label)
            cleaned.append(label)
    return cleaned


def get_default_world_classes() -> list[str]:
    env_raw = os.getenv("WORLD_CLASSES", "").strip()
    parsed = parse_class_list(env_raw)
    return parsed if parsed else list(DEFAULT_WORLD_CLASSES)


def get_active_classes() -> list[str]:
    return list(_active_classes)


def is_open_vocabulary_model(model_name: str) -> bool:
    lower = (model_name or "").lower()
    return "world" in lower

PRECISION_PRESETS: dict[str, dict[str, Any]] = {
    "fast": {
        "imgsz": 640,
        "iou": 0.50,
        "agnostic_nms": False,
        "enhance": False,
        "sharpen": False,
        "max_dim": 768,
    },
    "balanced": {
        "imgsz": 800,
        "iou": 0.45,
        "agnostic_nms": True,
        "enhance": True,
        "sharpen": False,
        "max_dim": 1024,
    },
    "high": {
        "imgsz": 960,
        "iou": 0.42,
        "agnostic_nms": True,
        "enhance": True,
        "sharpen": True,
        "max_dim": 1280,
    },
}


def get_precision_preset(precision: str | None) -> tuple[str, dict[str, Any]]:
    key = (precision or os.getenv("DEFAULT_PRECISION", "balanced")).strip().lower()
    if key not in PRECISION_PRESETS:
        key = "balanced"
    return key, PRECISION_PRESETS[key]


def enhance_frame_for_detection(
    image_bgr: np.ndarray,
    apply_clahe: bool = True,
    apply_sharpen: bool = False,
) -> tuple[np.ndarray, bool]:
    """
    Improve object edge clarity on dim or soft indoor webcam frames
    without distorting object colors.
    """
    enhanced = False
    out = image_bgr

    if apply_clahe:
        lab = cv2.cvtColor(out, cv2.COLOR_BGR2LAB)
        l_chan, a_chan, b_chan = cv2.split(lab)
        l_mean = float(np.mean(l_chan))
        l_std = float(np.std(l_chan))
        if l_mean < 118.0 or l_std < 44.0:
            clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
            l_chan = clahe.apply(l_chan)
            out = cv2.cvtColor(cv2.merge((l_chan, a_chan, b_chan)), cv2.COLOR_LAB2BGR)
            enhanced = True

    if apply_sharpen:
        blurred = cv2.GaussianBlur(out, (0, 0), sigmaX=1.2)
        out = cv2.addWeighted(out, 1.25, blurred, -0.25, 0)
        enhanced = True

    return out, enhanced


def get_relative_size(area_ratio: float) -> str:
    """Coarse bounding-box coverage label (NOT physical distance)."""
    if area_ratio >= 0.22:
        return "large"
    if area_ratio >= 0.06:
        return "medium"
    return "small"

VOWELS = ("a", "e", "i", "o", "u")

IRREGULAR_PLURALS = {
    "person": "people",
    "knife": "knives",
    "toothbrush": "toothbrushes",
    "bench": "benches",
    "bus": "buses",
    "couch": "couches",
    "mouse": "mice",
    "scissors": "pairs of scissors",
    "glasses": "glasses",
    "skis": "skis",
    "jeans": "jeans",
    "wine glass": "wine glasses",
    "teddy bear": "teddy bears",
    "hair drier": "hair dryers",
}

UNCOUNTABLE_OR_PLURAL_LABELS = {"scissors", "skis", "broccoli"}

LABEL_DISPLAY_OVERRIDES = {
    "tv": "TV screen",
    "cell phone": "phone",
    "dining table": "table",
    "potted plant": "potted plant",
    "hair drier": "hair dryer",
    "sports ball": "ball",
    "traffic light": "traffic light",
    "fire hydrant": "fire hydrant",
    "stop sign": "stop sign",
}

NUMBER_WORDS = {
    1: "one",
    2: "two",
    3: "three",
    4: "four",
    5: "five",
    6: "six",
    7: "seven",
    8: "eight",
    9: "nine",
    10: "ten",
}


def get_display_label(raw_label: str) -> str:
    return LABEL_DISPLAY_OVERRIDES.get(raw_label.lower(), raw_label)


def _article_for(phrase: str) -> str:
    cleaned = phrase.strip().lower()
    if cleaned in UNCOUNTABLE_OR_PLURAL_LABELS:
        return ""
    if cleaned.startswith(("hour", "honest")):
        return "an "
    return "an " if cleaned[:1] in VOWELS else "a "


def pluralize_label(label: str, count: int) -> str:
    display = get_display_label(label)
    if count == 1:
        return f"{_article_for(display)}{display}"
    plural = IRREGULAR_PLURALS.get(label.lower())
    if not plural:
        if display.endswith(("s", "x", "z", "ch", "sh")):
            plural = f"{display}es"
        elif display.endswith("y") and len(display) > 1 and display[-2] not in VOWELS:
            plural = f"{display[:-1]}ies"
        else:
            plural = f"{display}s"
    word_count = NUMBER_WORDS.get(count, str(count))
    return f"{word_count} {plural}"


def get_horizontal_position(cx_ratio: float) -> tuple[str, str]:
    """Map normalized horizontal bbox center (0..1) to frame side."""
    if cx_ratio < 0.35:
        return "left", "on your left"
    if cx_ratio > 0.65:
        return "right", "on your right"
    return "center", "in front of you"


def get_vertical_position(cy_ratio: float) -> str:
    if cy_ratio < 0.33:
        return "upper"
    if cy_ratio > 0.67:
        return "lower"
    return "middle"


def format_object_sentence(label: str, position_phrase: str, count: int = 1) -> str:
    noun_phrase = pluralize_label(label, count)
    verb = "is" if count == 1 else "are"
    sentence = f"{noun_phrase} {verb} {position_phrase}."
    return sentence[0].upper() + sentence[1:]


def decode_image_bytes(image_bytes: bytes) -> np.ndarray:
    """
    Decode raw image bytes into an OpenCV BGR numpy array.
    Uses Pillow first to respect EXIF orientation from mobile cameras.
    """
    if not image_bytes:
        raise ValueError("Empty image data.")

    try:
        with Image.open(io.BytesIO(image_bytes)) as pil_img:
            pil_img = ImageOps.exif_transpose(pil_img)
            if pil_img.mode not in ("RGB", "L"):
                pil_img = pil_img.convert("RGB")
            elif pil_img.mode == "L":
                pil_img = pil_img.convert("RGB")
            rgb = np.array(pil_img)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        # Fallback to direct OpenCV decode
        np_arr = np.frombuffer(image_bytes, np.uint8)
        image = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Could not decode image. Provide a valid JPEG, PNG, or WebP file.")
        return image


def resize_for_inference(image: np.ndarray, max_dim: int) -> tuple[np.ndarray, float]:
    """Downscale image keeping aspect ratio if larger than max_dim. Returns (resized, scale)."""
    height, width = image.shape[:2]
    largest = max(height, width)
    if largest <= max_dim or max_dim <= 0:
        return image, 1.0
    scale = max_dim / float(largest)
    new_w = max(1, int(round(width * scale)))
    new_h = max(1, int(round(height * scale)))
    resized = cv2.resize(image, (new_w, new_h), interpolation=cv2.INTER_AREA)
    return resized, scale


def get_detector_status() -> dict[str, Any]:
    return dict(_model_state)


def _detect_device() -> str:
    try:
        import torch

        if torch.cuda.is_available():
            return "cuda"
    except Exception:
        pass
    return "cpu"


def load_model(force: bool = False):
    """
    Initialize the detection model once in a thread-safe manner.

    Tries the configured YOLO_MODEL first (default: yolov8s-worldv2.pt, an open-vocabulary
    model pretrained on millions of image-text pairs). Falls back cleanly to yolo11s.pt
    and yolo11n.pt if the open-vocabulary model or CLIP encoder is unavailable.
    """
    global _model, _is_world_model, _active_classes
    if _model is not None and not force:
        return _model

    with _model_lock:
        if _model is not None and not force:
            return _model

        requested = os.getenv("YOLO_MODEL", "yolov8s-worldv2.pt").strip() or "yolov8s-worldv2.pt"
        candidates: list[str] = []
        for cand in (requested, "yolo11s.pt", "yolo11n.pt"):
            if cand not in candidates:
                candidates.append(cand)

        last_exc: Exception | None = None
        for model_name in candidates:
            _model_state.update(
                {
                    "loading": True,
                    "error": None,
                    "model_name": model_name,
                }
            )
            start = time.perf_counter()
            try:
                device = _detect_device()
                if is_open_vocabulary_model(model_name):
                    from ultralytics import YOLOWorld

                    model = YOLOWorld(model_name)
                    classes = get_default_world_classes()
                    model.set_classes(classes)
                    _is_world_model = True
                    _active_classes = list(classes)
                else:
                    from ultralytics import YOLO

                    model = YOLO(model_name)
                    _is_world_model = False
                    names = getattr(model, "names", None) or {}
                    _active_classes = [str(v) for v in names.values()] if isinstance(names, dict) else list(names)

                _model = model
                elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
                _model_state.update(
                    {
                        "loaded": True,
                        "loading": False,
                        "error": None,
                        "model_name": model_name,
                        "load_time_ms": elapsed_ms,
                        "device": device,
                        "open_vocabulary": _is_world_model,
                        "class_count": len(_active_classes),
                    }
                )
                return _model
            except Exception as exc:
                last_exc = exc
                continue

        _model_state.update(
            {
                "loaded": False,
                "loading": False,
                "error": str(last_exc) if last_exc else "Unknown model load error.",
            }
        )
        raise last_exc if last_exc else RuntimeError("Failed to load YOLO model.")


def update_world_classes(new_classes: str | list[str]) -> dict[str, Any]:
    """Update YOLO-World's active vocabulary dynamically at runtime."""
    global _active_classes
    cleaned = parse_class_list(new_classes)
    if not cleaned:
        raise ValueError("Provide at least one object class name (comma-separated).")

    model = load_model()
    if not _is_world_model:
        return {
            "updated": False,
            "open_vocabulary": False,
            "model": _model_state["model_name"],
            "classes": get_active_classes(),
            "message": (
                f"Active model ({_model_state['model_name']}) uses fixed COCO classes. "
                "Set YOLO_MODEL=yolov8s-worldv2.pt (with CLIP installed) to customize object names."
            ),
        }

    with _inference_lock:
        model.set_classes(cleaned)
        _active_classes = list(cleaned)
        _model_state["class_count"] = len(_active_classes)

    return {
        "updated": True,
        "open_vocabulary": True,
        "model": _model_state["model_name"],
        "classes": list(_active_classes),
        "class_count": len(_active_classes),
    }


def build_detection_summary(objects: list[dict[str, Any]], max_groups: int = 4) -> str:
    """Create a concise, natural spoken summary from detected objects."""
    if not objects:
        return "No common objects were detected in this view."

    # Group by (label, position) preserving priority order
    grouped: dict[tuple[str, str, str], int] = {}
    for obj in objects:
        key = (obj["label"], obj["position"], obj["position_phrase"])
        grouped[key] = grouped.get(key, 0) + 1

    sentences: list[str] = []
    for (label, _pos, pos_phrase), count in list(grouped.items())[:max_groups]:
        sentences.append(format_object_sentence(label, pos_phrase, count))

    remaining = max(0, len(grouped) - max_groups)
    if remaining == 1:
        sentences.append("One more object is also visible.")
    elif remaining > 1:
        sentences.append(f"{remaining} more object types are also visible.")

    return " ".join(sentences)


def detect_objects(
    image_bgr: np.ndarray,
    confidence: float | None = None,
    max_detections: int = 20,
    precision: str | None = None,
) -> dict[str, Any]:
    """
    Run YOLO11 object detection on an OpenCV BGR image.

    Supports precision presets ("fast", "balanced", "high") with higher imgsz,
    class-agnostic NMS, and automatic LAB-CLAHE lighting enhancement.
    """
    if image_bgr is None or image_bgr.size == 0:
        raise ValueError("Invalid empty image array.")

    default_conf = float(os.getenv("DEFAULT_CONFIDENCE", "0.30"))
    conf_thresh = default_conf if confidence is None else float(confidence)
    conf_thresh = max(0.10, min(0.95, conf_thresh))
    max_detections = max(1, min(50, int(max_detections)))

    precision_key, preset = get_precision_preset(precision)
    env_max_dim = os.getenv("MAX_DETECTION_IMAGE_DIM")
    max_dim = max(preset["max_dim"], int(env_max_dim)) if env_max_dim else preset["max_dim"]
    imgsz = preset["imgsz"]

    orig_h, orig_w = image_bgr.shape[:2]
    resized, scale = resize_for_inference(image_bgr, max_dim)

    enhanced = False
    if preset["enhance"] or preset["sharpen"]:
        resized, enhanced = enhance_frame_for_detection(
            resized,
            apply_clahe=preset["enhance"],
            apply_sharpen=preset["sharpen"],
        )

    model = load_model()
    start = time.perf_counter()

    with _inference_lock:
        results = model.predict(
            source=resized,
            conf=conf_thresh,
            iou=preset["iou"],
            imgsz=imgsz,
            agnostic_nms=preset["agnostic_nms"],
            max_det=max_detections,
            verbose=False,
            device=_model_state["device"],
        )

    inference_ms = round((time.perf_counter() - start) * 1000, 1)

    objects: list[dict[str, Any]] = []
    inv_scale = 1.0 / scale if scale > 0 else 1.0

    if results:
        result = results[0]
        names = result.names or {}
        boxes = result.boxes
        if boxes is not None and len(boxes) > 0:
            xyxy = boxes.xyxy.cpu().numpy()
            confs = boxes.conf.cpu().numpy()
            clss = boxes.cls.cpu().numpy()

            for box, conf, cls_id in zip(xyxy, confs, clss):
                x1, y1, x2, y2 = [float(v) * inv_scale for v in box]
                x1 = max(0.0, min(float(orig_w), x1))
                y1 = max(0.0, min(float(orig_h), y1))
                x2 = max(0.0, min(float(orig_w), x2))
                y2 = max(0.0, min(float(orig_h), y2))

                box_w = max(0.0, x2 - x1)
                box_h = max(0.0, y2 - y1)
                if box_w < 1.0 or box_h < 1.0:
                    continue

                cx_ratio = ((x1 + x2) / 2.0) / float(orig_w)
                cy_ratio = ((y1 + y2) / 2.0) / float(orig_h)
                area_ratio = (box_w * box_h) / float(orig_w * orig_h)

                position, pos_phrase = get_horizontal_position(cx_ratio)
                vertical_pos = get_vertical_position(cy_ratio)

                raw_label = str(names.get(int(cls_id), f"class_{int(cls_id)}"))
                display_label = get_display_label(raw_label)

                objects.append(
                    {
                        "label": raw_label,
                        "display_label": display_label,
                        "confidence": round(float(conf), 3),
                        "position": position,
                        "position_phrase": pos_phrase,
                        "vertical_position": vertical_pos,
                        "relative_size": get_relative_size(area_ratio),
                        "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
                        "normalized_bbox": [
                            round(x1 / orig_w, 4),
                            round(y1 / orig_h, 4),
                            round(x2 / orig_w, 4),
                            round(y2 / orig_h, 4),
                        ],
                        "area_ratio": round(area_ratio, 4),
                        "sentence": format_object_sentence(raw_label, pos_phrase, 1),
                    }
                )

    # Prioritize center frame items, then higher confidence, then relative frame area
    position_priority = {"center": 0, "left": 1, "right": 1}
    objects.sort(
        key=lambda o: (
            position_priority.get(o["position"], 2),
            -o["confidence"],
            -o["area_ratio"],
        )
    )

    summary = build_detection_summary(objects)

    return {
        "objects": objects,
        "summary": summary,
        "count": len(objects),
        "confidence_threshold": conf_thresh,
        "precision": precision_key,
        "imgsz": imgsz,
        "enhanced": enhanced,
        "model": _model_state["model_name"],
        "open_vocabulary": _is_world_model,
        "image_size": {"width": orig_w, "height": orig_h},
        "inference_ms": inference_ms,
        "position_note": (
            "Left, center, and right indicate horizontal position within the camera frame, "
            "not physical distance."
        ),
    }
