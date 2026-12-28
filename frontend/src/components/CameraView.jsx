import React from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  ScanEye,
  X,
} from 'lucide-react';

const POSITION_COLORS = {
  center: '#22d3ee',
  left: '#38bdf8',
  right: '#60a5fa',
};

export function CameraView({
  videoRef,
  isCameraActive,
  isCameraStarting,
  cameraError,
  facingMode,
  uploadedPreviewUrl,
  onClearUploadedPreview,
  onStartCamera,
  isScanning,
  isBusy,
  busyLabel,
  objects = [],
  ocrLines = [],
  showOverlays = true,
  lastMode,
}) {
  const showUpload = Boolean(uploadedPreviewUrl);
  const showLiveVideo = isCameraActive && !showUpload;

  return (
    <section
      className="card camera-card"
      aria-label="Camera preview and visual analysis view"
    >
      <div className="camera-stage">
        {/* Live video element always mounted so ref stays attached */}
        <video
          ref={videoRef}
          className={`camera-media ${showLiveVideo ? 'is-visible' : 'is-hidden'} ${
            facingMode === 'user' ? 'is-mirrored' : ''
          }`}
          playsInline
          muted
          autoPlay
          aria-label="Live camera feed"
        />

        {/* Uploaded image preview */}
        {showUpload && (
          <img
            src={uploadedPreviewUrl}
            alt="Uploaded image selected for analysis"
            className="camera-media is-visible camera-media--contain"
          />
        )}

        {/* Bounding box overlay for objects and OCR regions */}
        {showOverlays && (showLiveVideo || showUpload) && (objects.length > 0 || ocrLines.length > 0) && (
          <svg
            className="camera-overlay"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {/* Subtle frame-third guide lines when scanning */}
            {isScanning && (
              <>
                <line x1="35" y1="0" x2="35" y2="100" stroke="rgba(34,211,238,0.22)" strokeWidth="0.35" strokeDasharray="2 2" />
                <line x1="65" y1="0" x2="65" y2="100" stroke="rgba(34,211,238,0.22)" strokeWidth="0.35" strokeDasharray="2 2" />
              </>
            )}

            {objects.map((obj, index) => {
              const box = obj.normalized_bbox;
              if (!box || box.length !== 4) return null;
              const [nx1, ny1, nx2, ny2] = box;
              const x = (facingMode === 'user' && showLiveVideo ? 1 - nx2 : nx1) * 100;
              const y = ny1 * 100;
              const w = Math.max(0.5, (nx2 - nx1) * 100);
              const h = Math.max(0.5, (ny2 - ny1) * 100);
              const color = POSITION_COLORS[obj.position] || '#22d3ee';
              const label = `${obj.display_label || obj.label} (${Math.round((obj.confidence || 0) * 100)}%)`;

              return (
                <g key={`obj-${index}-${obj.label}`}>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="rgba(14, 165, 233, 0.08)"
                    stroke={color}
                    strokeWidth="0.65"
                    rx="1"
                  />
                  <rect
                    x={x}
                    y={Math.max(0, y - 5.2)}
                    width={Math.min(48, label.length * 1.9 + 3)}
                    height="5"
                    fill="#060d1f"
                    fillOpacity="0.88"
                    rx="0.8"
                  />
                  <text
                    x={x + 1.2}
                    y={Math.max(3.6, y - 1.5)}
                    fill={color}
                    fontSize="3.1"
                    fontWeight="700"
                    fontFamily="system-ui, sans-serif"
                  >
                    {label}
                  </text>
                </g>
              );
            })}

            {lastMode !== 'detect' &&
              ocrLines.map((line, index) => {
                const box = line.normalized_bbox;
                if (!box || box.length !== 4) return null;
                const [nx1, ny1, nx2, ny2] = box;
                const x = (facingMode === 'user' && showLiveVideo ? 1 - nx2 : nx1) * 100;
                const y = ny1 * 100;
                const w = Math.max(0.5, (nx2 - nx1) * 100);
                const h = Math.max(0.5, (ny2 - ny1) * 100);
                return (
                  <rect
                    key={`ocr-${index}`}
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="rgba(16, 185, 129, 0.14)"
                    stroke="#34d399"
                    strokeWidth="0.45"
                    strokeDasharray="1.5 1"
                    rx="0.6"
                  />
                );
              })}
          </svg>
        )}

        {/* Top status badges */}
        {(showLiveVideo || showUpload) && (
          <div className="camera-badges">
            {isScanning && (
              <span className="badge badge--live" role="status">
                <span className="pulse-dot" aria-hidden="true" />
                Live Scanning
              </span>
            )}
            {showLiveVideo && !isScanning && (
              <span className="badge badge--camera">
                <Camera size={14} aria-hidden="true" />
                Camera Ready
              </span>
            )}
            {showUpload && (
              <span className="badge badge--upload">Uploaded Image</span>
            )}
          </div>
        )}

        {/* Clear uploaded image button */}
        {showUpload && (
          <button
            type="button"
            className="camera-dismiss-btn"
            onClick={onClearUploadedPreview}
            aria-label="Clear uploaded image and return to camera view"
          >
            <X size={18} aria-hidden="true" />
            <span>Close Preview</span>
          </button>
        )}

        {/* Placeholder when camera is off and no upload */}
        {!showLiveVideo && !showUpload && (
          <div className="camera-placeholder">
            {cameraError ? (
              <div className="camera-error-box" role="alert">
                <CameraOff size={44} className="camera-error-icon" aria-hidden="true" />
                <h2>Camera Unavailable</h2>
                <p>{cameraError}</p>
                <button
                  type="button"
                  className="btn btn--primary btn--md"
                  onClick={onStartCamera}
                >
                  <Camera size={20} aria-hidden="true" />
                  <span>Try Camera Again</span>
                </button>
              </div>
            ) : isCameraStarting ? (
              <div className="camera-idle-box" role="status">
                <Loader2 size={44} className="spin accent-icon" aria-hidden="true" />
                <p>Opening camera…</p>
              </div>
            ) : (
              <div className="camera-idle-box">
                <div className="camera-idle-icon" aria-hidden="true">
                  <ScanEye size={48} />
                </div>
                <h2>Ready to Assist</h2>
                <p>
                  Start your camera to scan objects and read text aloud, or upload an image from your device.
                </p>
                <button
                  type="button"
                  className="btn btn--primary btn--lg"
                  onClick={onStartCamera}
                >
                  <Camera size={22} aria-hidden="true" />
                  <span>Start Camera</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Busy indicator overlay */}
        {isBusy && (
          <div className="camera-busy-pill" role="status" aria-live="polite">
            <Loader2 size={18} className="spin" aria-hidden="true" />
            <span>{busyLabel || 'Analyzing image…'}</span>
          </div>
        )}
      </div>

      {/* Subtle frame-zone legend */}
      {showLiveVideo && (
        <div className="frame-legend" aria-hidden="true">
          <span>Left Frame</span>
          <span>Center (In Front)</span>
          <span>Right Frame</span>
        </div>
      )}
    </section>
  );
}
