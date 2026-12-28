/**
 * Detection Stabilizer
 * Reduces single-frame webcam hallucinations and bounding-box jitter during live scanning.
 *
 * How it works:
 * - High-confidence detections (>= instantConfirmThreshold) are confirmed immediately.
 * - Borderline detections (< instantConfirmThreshold) require 2 matching frames (same label + IoU >= 0.35).
 * - Confirmed bounding boxes are exponentially smoothed so overlays glide cleanly instead of jumping.
 */

function computeIoU(a, b) {
  if (!a || !b || a.length !== 4 || b.length !== 4) return 0;
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]);
  const y2 = Math.min(a[3], b[3]);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const areaB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

function smoothBox(prevBox, nextBox, alpha = 0.6) {
  if (!prevBox || prevBox.length !== 4) return nextBox;
  return nextBox.map((val, i) => Number((alpha * val + (1 - alpha) * prevBox[i]).toFixed(4)));
}

export class DetectionStabilizer {
  constructor() {
    this.tracks = [];
    this.frameIndex = 0;
  }

  reset() {
    this.tracks = [];
    this.frameIndex = 0;
  }

  /**
   * Filter and smooth detections for the current live frame.
   */
  update(detections = [], { instantConfirmThreshold = 0.5, minHits = 2, maxMissedFrames = 1 } = {}) {
    this.frameIndex += 1;
    const unmatchedTracks = new Set(this.tracks.map((_, idx) => idx));
    const nextTracks = [];

    for (const det of detections) {
      const box = det.normalized_bbox;
      let bestIdx = -1;
      let bestIoU = 0;

      for (const idx of unmatchedTracks) {
        const track = this.tracks[idx];
        if (track.label !== det.label) continue;
        const iou = computeIoU(track.lastBox, box);
        if (iou > bestIoU && iou >= 0.32) {
          bestIoU = iou;
          bestIdx = idx;
        }
      }

      if (bestIdx !== -1) {
        unmatchedTracks.delete(bestIdx);
        const prev = this.tracks[bestIdx];
        const smoothedBox = smoothBox(prev.lastBox, box, 0.62);
        const hits = prev.hits + 1;
        const confirmed = prev.confirmed || det.confidence >= instantConfirmThreshold || hits >= minHits;
        nextTracks.push({
          label: det.label,
          lastBox: smoothedBox,
          hits,
          missed: 0,
          confirmed,
          object: {
            ...det,
            normalized_bbox: smoothedBox,
            stability_hits: hits,
          },
        });
      } else {
        const confirmed = det.confidence >= instantConfirmThreshold;
        nextTracks.push({
          label: det.label,
          lastBox: box,
          hits: 1,
          missed: 0,
          confirmed,
          object: {
            ...det,
            stability_hits: 1,
          },
        });
      }
    }

    // Brief grace period for confirmed objects that blinked out for 1 frame
    for (const idx of unmatchedTracks) {
      const track = this.tracks[idx];
      if (track.confirmed && track.missed < maxMissedFrames) {
        nextTracks.push({
          ...track,
          missed: track.missed + 1,
        });
      }
    }

    this.tracks = nextTracks;

    return this.tracks
      .filter((t) => t.confirmed && t.missed === 0)
      .map((t) => t.object);
  }
}
