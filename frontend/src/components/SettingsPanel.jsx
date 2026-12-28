import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, Server, Sparkles, X } from 'lucide-react';
import { getApiBaseUrl } from '../services/api';

export function SettingsPanel({
  isOpen,
  onClose,
  settings,
  onUpdateSetting,
  onResetSettings,
  voices,
  hapticsSupported,
  vlmInfo,
  onTestBackend,
  backendStatus,
  activeModel = '',
  openVocabulary = false,
  onSaveCustomClasses,
}) {
  const closeBtnRef = useRef(null);
  const [classesInput, setClassesInput] = useState(
    'person, cup, mug, plate, bowl, glass, bottle, spoon, fork, knife, chair, table, door, window, phone, laptop, book, pen, keys, wallet, glasses, watch, charger, backpack, shoes'
  );
  const [classesStatus, setClassesStatus] = useState('');
  const [savingClasses, setSavingClasses] = useState(false);

  const handleApplyClasses = async () => {
    if (!onSaveCustomClasses) return;
    setSavingClasses(true);
    setClassesStatus('');
    try {
      const res = await onSaveCustomClasses(classesInput);
      if (res?.updated) {
        setClassesStatus(`Updated ${res.class_count} custom classes on ${res.model}.`);
      } else {
        setClassesStatus(res?.message || 'Active model uses fixed COCO classes.');
      }
    } catch (err) {
      setClassesStatus(err?.message || 'Could not update custom classes.');
    } finally {
      setSavingClasses(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      closeBtnRef.current?.focus();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeApiBase = getApiBaseUrl(settings.apiUrlOverride);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="settings-title">Accessibility &amp; Detection Settings</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={22} aria-hidden="true" />
          </button>
        </div>

        <div className="modal-body">
          {/* Accessibility */}
          <fieldset className="settings-group">
            <legend>Accessibility &amp; Display</legend>

            <label className="toggle-row">
              <span>
                <strong>High-Contrast Mode</strong>
                <small>Pure black background with bright cyan/white text</small>
              </span>
              <input
                type="checkbox"
                checked={settings.highContrast}
                onChange={(e) => onUpdateSetting('highContrast', e.target.checked)}
              />
            </label>

            <div className="field-row">
              <label htmlFor="font-size-select">
                <strong>Text Size</strong>
              </label>
              <select
                id="font-size-select"
                value={settings.fontSize}
                onChange={(e) => onUpdateSetting('fontSize', e.target.value)}
              >
                <option value="normal">Normal (Readable)</option>
                <option value="large">Large</option>
                <option value="xlarge">Extra Large</option>
              </select>
            </div>

            <label className="toggle-row">
              <span>
                <strong>Voice Feedback for Actions</strong>
                <small>Confirm button presses and mode changes aloud</small>
              </span>
              <input
                type="checkbox"
                checked={settings.actionFeedback}
                onChange={(e) => onUpdateSetting('actionFeedback', e.target.checked)}
              />
            </label>

            <label className="toggle-row">
              <span>
                <strong>Vibration Feedback</strong>
                <small>
                  {hapticsSupported
                    ? 'Haptic taps on supported mobile devices'
                    : 'Not supported on this device/browser'}
                </small>
              </span>
              <input
                type="checkbox"
                checked={settings.hapticsEnabled}
                disabled={!hapticsSupported}
                onChange={(e) => onUpdateSetting('hapticsEnabled', e.target.checked)}
              />
            </label>

            <label className="toggle-row">
              <span>
                <strong>Show Bounding Boxes</strong>
                <small>Display detected object &amp; text outlines over preview</small>
              </span>
              <input
                type="checkbox"
                checked={settings.showOverlays}
                onChange={(e) => onUpdateSetting('showOverlays', e.target.checked)}
              />
            </label>

            <label className="toggle-row">
              <span>
                <strong>Auto-Scan on Camera Start</strong>
                <small>Begin detecting and announcing objects right after the camera opens</small>
              </span>
              <input
                type="checkbox"
                checked={settings.autoScanOnCameraStart}
                onChange={(e) => onUpdateSetting('autoScanOnCameraStart', e.target.checked)}
              />
            </label>

            <label className="toggle-row">
              <span>
                <strong>Auto-Speak Uploaded Images</strong>
                <small>Automatically announce analysis results after upload</small>
              </span>
              <input
                type="checkbox"
                checked={settings.autoSpeakUpload}
                onChange={(e) => onUpdateSetting('autoSpeakUpload', e.target.checked)}
              />
            </label>
          </fieldset>

          {/* Speech */}
          <fieldset className="settings-group">
            <legend>Speech Settings</legend>

            <label className="slider-field">
              <span className="slider-label">
                <span>Speech Speed</span>
                <strong>{settings.speechRate.toFixed(1)}×</strong>
              </span>
              <input
                type="range"
                min="0.6"
                max="1.8"
                step="0.1"
                value={settings.speechRate}
                onChange={(e) => onUpdateSetting('speechRate', Number(e.target.value))}
              />
            </label>

            <label className="slider-field">
              <span className="slider-label">
                <span>Speech Volume</span>
                <strong>{Math.round(settings.speechVolume * 100)}%</strong>
              </span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.speechVolume}
                onChange={(e) => onUpdateSetting('speechVolume', Number(e.target.value))}
              />
            </label>

            <label className="slider-field">
              <span className="slider-label">
                <span>Announcement Cooldown (avoid repeats)</span>
                <strong>{settings.speechCooldownSec}s</strong>
              </span>
              <input
                type="range"
                min="2"
                max="20"
                step="1"
                value={settings.speechCooldownSec}
                onChange={(e) => onUpdateSetting('speechCooldownSec', Number(e.target.value))}
              />
            </label>

            {voices.length > 0 && (
              <div className="field-row">
                <label htmlFor="voice-select">
                  <strong>Voice</strong>
                </label>
                <select
                  id="voice-select"
                  value={settings.voiceURI}
                  onChange={(e) => onUpdateSetting('voiceURI', e.target.value)}
                >
                  <option value="">System Default (English preferred)</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </fieldset>

          {/* Detection & AI */}
          <fieldset className="settings-group">
            <legend>Detection &amp; Scanning</legend>

            <div className="field-row">
              <label htmlFor="precision-select">
                <strong>Detection Precision</strong>
              </label>
              <select
                id="precision-select"
                value={settings.precision}
                onChange={(e) => onUpdateSetting('precision', e.target.value)}
              >
                <option value="fast">Fast (640px, lowest delay)</option>
                <option value="balanced">Balanced (800px + auto lighting)</option>
                <option value="high">High Accuracy (960px + sharpen)</option>
              </select>
            </div>

            <label className="toggle-row">
              <span>
                <strong>Stability Filter (Less Flicker)</strong>
                <small>Confirms borderline detections across 2 frames to cut false positives</small>
              </span>
              <input
                type="checkbox"
                checked={settings.stabilizeDetections}
                onChange={(e) => onUpdateSetting('stabilizeDetections', e.target.checked)}
              />
            </label>

            <label className="slider-field">
              <span className="slider-label">
                <span>Object Detection Sensitivity (Confidence)</span>
                <strong>{Math.round(settings.confidence * 100)}%</strong>
              </span>
              <input
                type="range"
                min="0.15"
                max="0.85"
                step="0.05"
                value={settings.confidence}
                onChange={(e) => onUpdateSetting('confidence', Number(e.target.value))}
              />
              <small>Lower finds more objects (may include false positives). Higher is stricter.</small>
            </label>

            <label className="slider-field">
              <span className="slider-label">
                <span>OCR Text Confidence</span>
                <strong>{Math.round(settings.ocrConfidence * 100)}%</strong>
              </span>
              <input
                type="range"
                min="0.15"
                max="0.8"
                step="0.05"
                value={settings.ocrConfidence}
                onChange={(e) => onUpdateSetting('ocrConfidence', Number(e.target.value))}
              />
            </label>

            <label className="slider-field">
              <span className="slider-label">
                <span>Scan Interval</span>
                <strong>{(settings.scanIntervalMs / 1000).toFixed(1)}s</strong>
              </span>
              <input
                type="range"
                min="1200"
                max="6000"
                step="200"
                value={settings.scanIntervalMs}
                onChange={(e) => onUpdateSetting('scanIntervalMs', Number(e.target.value))}
              />
            </label>

            <label className="toggle-row">
              <span>
                <strong>Enhanced Vision AI Scene Mode</strong>
                <small>
                  {vlmInfo?.configured
                    ? `Optional VLM ready (${vlmInfo.provider}). Used when describing scenes.`
                    : 'Optional API key not set on backend. Local scene description is active.'}
                </small>
              </span>
              <input
                type="checkbox"
                checked={settings.useVlm}
                onChange={(e) => onUpdateSetting('useVlm', e.target.checked)}
              />
            </label>

            <div className="field-stack">
              <label htmlFor="custom-classes-input">
                <strong>Custom Object Vocabulary (YOLO-World)</strong>
                <small>
                  {openVocabulary
                    ? `Open-vocabulary active (${activeModel || 'YOLO-World'}). Edit comma-separated objects to detect:`
                    : `Requires YOLO-World (yolov8s-worldv2.pt). Current model: ${activeModel || 'default'}.`}
                </small>
              </label>
              <div className="api-url-row">
                <input
                  id="custom-classes-input"
                  type="text"
                  value={classesInput}
                  onChange={(e) => setClassesInput(e.target.value)}
                  placeholder="plate, cup, mug, door, keys, pen"
                />
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={handleApplyClasses}
                  disabled={savingClasses}
                >
                  <Sparkles size={16} aria-hidden="true" />
                  <span>{savingClasses ? 'Saving…' : 'Apply'}</span>
                </button>
              </div>
              {classesStatus && <small className="muted-text">{classesStatus}</small>}
            </div>
          </fieldset>

          {/* Backend API */}
          <fieldset className="settings-group">
            <legend>Backend Connection</legend>
            <div className="field-stack">
              <label htmlFor="api-url-input">
                <strong>Custom API URL (optional)</strong>
                <small>
                  Leave blank to use <code>VITE_API_URL</code> or dev proxy. Active endpoint:{' '}
                  <code>{activeApiBase || 'same origin'}</code>
                </small>
              </label>
              <div className="api-url-row">
                <input
                  id="api-url-input"
                  type="url"
                  placeholder="https://your-visionmate-api.example.com"
                  value={settings.apiUrlOverride}
                  onChange={(e) => onUpdateSetting('apiUrlOverride', e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={onTestBackend}
                >
                  <Server size={16} aria-hidden="true" />
                  <span>{backendStatus === 'checking' ? 'Checking…' : 'Test'}</span>
                </button>
              </div>
            </div>
          </fieldset>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={onResetSettings}
          >
            <RotateCcw size={16} aria-hidden="true" />
            <span>Reset Defaults</span>
          </button>
          <button type="button" className="btn btn--primary btn--sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
