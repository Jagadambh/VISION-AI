"""
Scene description module for VisionMate.

Provides:
1. Local, zero-API-key rule-based natural scene descriptions built from YOLO detections
   and optional OCR results.
2. Optional Vision-Language Model (VLM) integration (Gemini or OpenAI-compatible API)
   when an API key is configured in environment variables.

Always clearly marks inferred descriptions separately from raw object detections,
and never makes distance or navigation safety claims.
"""

from __future__ import annotations

import base64
import os
from typing import Any

import cv2
import numpy as np
import requests

from detection import pluralize_label, resize_for_inference

SAFETY_PROMPT = (
    "You are VisionMate, an assistive visual-description tool for blind and low-vision users. "
    "Describe the visible scene concisely and naturally in 2 to 4 short sentences suitable for text-to-speech. "
    "Mention notable objects and whether they appear on the left, center (in front), or right side of the image, "
    "and briefly mention clearly legible text if present. "
    "IMPORTANT SAFETY RULES: "
    "1) Do NOT estimate exact physical distances (no feet, meters, inches, or steps). "
    "2) Do NOT state that a path is safe or clear for walking. "
    "3) Do NOT claim certainty about obscured details; use cautious phrasing like 'appears to be'. "
    "4) Keep tone calm, objective, and helpful."
)

# Heuristic scene cues based on COCO object labels
ENVIRONMENT_RULES: list[tuple[str, set[str], int]] = [
    ("a kitchen", {"refrigerator", "oven", "microwave", "toaster", "sink", "blender"}, 1),
    ("a living area or room", {"couch", "tv", "remote", "potted plant", "vase", "clock"}, 1),
    ("a bedroom", {"bed"}, 1),
    ("a bathroom", {"toilet", "toothbrush", "hair drier", "sink"}, 1),
    ("a desk or workspace", {"laptop", "keyboard", "mouse", "monitor", "book"}, 1),
    ("a dining area", {"dining table", "fork", "knife", "spoon", "bowl", "wine glass", "cup"}, 2),
    (
        "an outdoor street or road",
        {"car", "bus", "truck", "motorcycle", "bicycle", "traffic light", "stop sign", "fire hydrant", "parking meter"},
        1,
    ),
    ("an indoor room", {"chair", "dining table", "table", "bottle", "cup", "backpack", "handbag"}, 1),
]


def is_vlm_configured() -> dict[str, Any]:
    has_gemini = bool(os.getenv("GEMINI_API_KEY", "").strip())
    has_openai = bool(os.getenv("OPENAI_API_KEY", "").strip())
    provider = "gemini" if has_gemini else ("openai" if has_openai else None)
    return {
        "configured": has_gemini or has_openai,
        "provider": provider,
    }


def _infer_environment(objects: list[dict[str, Any]]) -> str | None:
    if not objects:
        return None
    labels = {obj["label"].lower() for obj in objects}
    for env_name, keywords, min_hits in ENVIRONMENT_RULES:
        hits = len(labels.intersection(keywords))
        if hits >= min_hits:
            return env_name
    return None


def _format_list(items: list[str]) -> str:
    if not items:
        return ""
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return f"{items[0]} and {items[1]}"
    return ", ".join(items[:-1]) + f", and {items[-1]}"


def build_local_scene_description(
    objects: list[dict[str, Any]],
    ocr_result: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generate a natural, cautious scene description from YOLO + OCR without any paid API."""
    if not objects and (not ocr_result or not ocr_result.get("has_text")):
        return {
            "description": (
                "No recognizable objects or legible text were detected in this image. "
                "Try holding the camera steady in brighter light or moving closer to the subject."
            ),
            "inferred_environment": None,
            "source": "local_rule_based",
            "is_inferred": True,
            "provider": None,
            "fallback_used": False,
        }

    parts: list[str] = []
    env_guess = _infer_environment(objects)
    if env_guess:
        parts.append(f"Based on detected objects, this appears to be {env_guess}.")
    elif objects:
        parts.append("Here is what was detected in the camera view.")

    # Group objects by side
    by_side: dict[str, dict[str, int]] = {"center": {}, "right": {}, "left": {}}
    for obj in objects:
        pos = obj.get("position", "center")
        if pos not in by_side:
            pos = "center"
        lbl = obj["label"]
        by_side[pos][lbl] = by_side[pos].get(lbl, 0) + 1

    side_phrases = [
        ("center", "In front of you in the frame"),
        ("left", "On your left"),
        ("right", "On your right"),
    ]
    for side_key, lead_in in side_phrases:
        counts = by_side[side_key]
        if not counts:
            continue
        sorted_items = sorted(counts.items(), key=lambda x: -x[1])[:4]
        noun_phrases = [pluralize_label(lbl, cnt) for lbl, cnt in sorted_items]
        first_cnt = sorted_items[0][1]
        verb = "is" if (len(sorted_items) == 1 and first_cnt == 1) else "are"
        parts.append(f"{lead_in}, there {verb} {_format_list(noun_phrases)}.")

    if ocr_result and ocr_result.get("has_text"):
        snippet = ocr_result.get("text", "").strip()
        if len(snippet) > 120:
            snippet = snippet[:117].rstrip() + "..."
        if snippet:
            parts.append(f'Visible text appears to read: "{snippet}".')

    return {
        "description": " ".join(parts),
        "inferred_environment": env_guess,
        "source": "local_rule_based",
        "is_inferred": True,
        "provider": None,
        "fallback_used": False,
    }


def _encode_image_b64(image_bgr: np.ndarray, max_dim: int = 768) -> str:
    resized, _ = resize_for_inference(image_bgr, max_dim)
    ok, buf = cv2.imencode(".jpg", resized, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
    if not ok:
        raise ValueError("Failed to encode image for vision model.")
    return base64.b64encode(buf.tobytes()).decode("ascii")


def _call_gemini_vlm(image_bgr: np.ndarray, detected_labels: list[str]) -> str:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip() or "gemini-2.0-flash"
    b64_image = _encode_image_b64(image_bgr)

    context_hint = ""
    if detected_labels:
        unique_labels = sorted(set(detected_labels))[:12]
        context_hint = f"\nDetected object hints (verify visually): {', '.join(unique_labels)}."

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": SAFETY_PROMPT + context_hint},
                    {
                        "inline_data": {
                            "mime_type": "image/jpeg",
                            "data": b64_image,
                        }
                    },
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "maxOutputTokens": 220,
        },
    }
    resp = requests.post(url, json=payload, timeout=18)
    resp.raise_for_status()
    data = resp.json()
    candidates = data.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini returned no scene description candidates.")
    parts = candidates[0].get("content", {}).get("parts", [])
    text = " ".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        raise RuntimeError("Gemini returned an empty scene description.")
    return text


def _call_openai_vlm(image_bgr: np.ndarray, detected_labels: list[str]) -> str:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    model = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"
    api_url = (
        os.getenv("OPENAI_API_URL", "https://api.openai.com/v1/chat/completions").strip()
        or "https://api.openai.com/v1/chat/completions"
    )
    b64_image = _encode_image_b64(image_bgr)

    context_hint = ""
    if detected_labels:
        unique_labels = sorted(set(detected_labels))[:12]
        context_hint = f"\nDetected object hints (verify visually): {', '.join(unique_labels)}."

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "temperature": 0.2,
        "max_tokens": 220,
        "messages": [
            {"role": "system", "content": SAFETY_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Describe what is visible in this scene." + context_hint},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/jpeg;base64,{b64_image}"},
                    },
                ],
            },
        ],
    }
    resp = requests.post(api_url, headers=headers, json=payload, timeout=18)
    resp.raise_for_status()
    data = resp.json()
    choices = data.get("choices") or []
    if not choices:
        raise RuntimeError("Vision API returned no choices.")
    text = str(choices[0].get("message", {}).get("content", "")).strip()
    if not text:
        raise RuntimeError("Vision API returned an empty description.")
    return text


def describe_scene(
    image_bgr: np.ndarray,
    objects: list[dict[str, Any]],
    ocr_result: dict[str, Any] | None = None,
    use_vlm: bool = False,
) -> dict[str, Any]:
    """
    Produce an inferred scene description.
    Uses optional VLM only when use_vlm=True AND a provider key is configured;
    always falls back cleanly to local rule-based description.
    """
    vlm_info = is_vlm_configured()
    if use_vlm and vlm_info["configured"]:
        provider = vlm_info["provider"]
        labels = [o["label"] for o in objects]
        try:
            if provider == "gemini":
                description = _call_gemini_vlm(image_bgr, labels)
            else:
                description = _call_openai_vlm(image_bgr, labels)
            return {
                "description": description,
                "inferred_environment": _infer_environment(objects),
                "source": "vision_language_model",
                "is_inferred": True,
                "provider": provider,
                "fallback_used": False,
            }
        except Exception as exc:
            local = build_local_scene_description(objects, ocr_result)
            local["fallback_used"] = True
            local["vlm_error"] = str(exc)
            return local

    return build_local_scene_description(objects, ocr_result)
