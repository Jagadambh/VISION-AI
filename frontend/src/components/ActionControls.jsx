import React, { useRef } from 'react';
import {
  Camera,
  CameraOff,
  FileText,
  Mic,
  MicOff,
  Pause,
  ScanEye,
  Sparkles,
  SwitchCamera,
  Upload,
} from 'lucide-react';

export function ActionControls({
  isCameraActive,
  isCameraStarting,
  isScanning,
  isBusy,
  isListening,
  onStartCamera,
  onStopCamera,
  onSwitchCamera,
  onToggleScan,
  onReadText,
  onDescribeScene,
  onToggleVoice,
  onUploadFile,
}) {
  const fileInputRef = useRef(null);

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    // Reset so selecting the same image again still triggers onChange
    event.target.value = '';
  };

  return (
    <section className="card controls-card" aria-label="Primary assistive actions">
      <div className="controls-grid">
        <button
          type="button"
          className={`action-btn ${isCameraActive ? 'action-btn--danger' : 'action-btn--primary'}`}
          onClick={isCameraActive ? onStopCamera : onStartCamera}
          disabled={isCameraStarting}
          aria-pressed={isCameraActive}
        >
          {isCameraActive ? (
            <CameraOff size={26} aria-hidden="true" />
          ) : (
            <Camera size={26} aria-hidden="true" />
          )}
          <span className="action-btn__title">
            {isCameraStarting
              ? 'Opening…'
              : isCameraActive
              ? 'Stop Camera'
              : 'Start Camera'}
          </span>
          <span className="action-btn__hint">
            {isCameraActive ? 'Turn off preview' : 'Rear / webcam'}
          </span>
        </button>

        <button
          type="button"
          className={`action-btn ${isScanning ? 'action-btn--active' : 'action-btn--cyan'}`}
          onClick={onToggleScan}
          aria-pressed={isScanning}
        >
          {isScanning ? (
            <Pause size={26} aria-hidden="true" />
          ) : (
            <ScanEye size={26} aria-hidden="true" />
          )}
          <span className="action-btn__title">
            {isScanning ? 'Pause Scan' : 'Scan Live'}
          </span>
          <span className="action-btn__hint">
            {isScanning ? 'Stop object loop' : 'Detect objects'}
          </span>
        </button>

        <button
          type="button"
          className="action-btn action-btn--secondary"
          onClick={onReadText}
          disabled={isBusy}
        >
          <FileText size={26} aria-hidden="true" />
          <span className="action-btn__title">Read Text</span>
          <span className="action-btn__hint">Signs &amp; labels</span>
        </button>

        <button
          type="button"
          className="action-btn action-btn--secondary"
          onClick={onDescribeScene}
          disabled={isBusy}
        >
          <Sparkles size={26} aria-hidden="true" />
          <span className="action-btn__title">Describe Scene</span>
          <span className="action-btn__hint">Full summary</span>
        </button>

        <button
          type="button"
          className={`action-btn ${isListening ? 'action-btn--listening' : 'action-btn--secondary'}`}
          onClick={onToggleVoice}
          aria-pressed={isListening}
        >
          {isListening ? (
            <MicOff size={26} aria-hidden="true" />
          ) : (
            <Mic size={26} aria-hidden="true" />
          )}
          <span className="action-btn__title">
            {isListening ? 'Listening…' : 'Voice Assistant'}
          </span>
          <span className="action-btn__hint">
            {isListening ? 'Tap to stop mic' : 'Hands-free commands'}
          </span>
        </button>

        <button
          type="button"
          className="action-btn action-btn--secondary"
          onClick={() => fileInputRef.current?.click()}
          disabled={isBusy}
        >
          <Upload size={26} aria-hidden="true" />
          <span className="action-btn__title">Upload Image</span>
          <span className="action-btn__hint">Analyze a photo</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={handleFileChange}
          aria-label="Choose an image file to analyze"
        />
      </div>

      <div className="controls-footer">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onSwitchCamera}
        >
          <SwitchCamera size={18} aria-hidden="true" />
          <span>Switch Camera</span>
        </button>
        <p className="controls-tip">
          Keyboard shortcuts: <kbd>S</kbd> Scan · <kbd>R</kbd> Read Text · <kbd>D</kbd> Describe · <kbd>Space</kbd> Repeat · <kbd>Esc</kbd> Stop Speech
        </p>
      </div>
    </section>
  );
}
