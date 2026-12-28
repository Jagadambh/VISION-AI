import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  FileText,
  Info,
  Sparkles,
  Volume2,
} from 'lucide-react';

function groupLabel(position) {
  if (position === 'center') return 'Center (In Front)';
  if (position === 'left') return 'Left Side';
  if (position === 'right') return 'Right Side';
  return position;
}

export function DetectionPanel({
  liveAnnouncement,
  lastMode,
  lastTimestamp,
  objects = [],
  ocrResult,
  sceneDescription,
  apiError,
  totalMs,
  isScanning = false,
  scanCount = 0,
  activeModel = '',
  openVocabulary = false,
  precision = 'balanced',
  onSpeakText,
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyOcr = async () => {
    const text = ocrResult?.text;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <section className="card results-card" aria-label="Detection and reading results">
      {/* Screen-reader polite announcement region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="results-header">
        <div>
          <h2>Detection Results</h2>
          <p className="muted-text">
            {isScanning
              ? `Live scanning active · ${scanCount} frame${scanCount === 1 ? '' : 's'} checked${
                  lastTimestamp ? ` · Last: ${lastTimestamp}` : ''
                }${totalMs ? ` · ${Math.round(totalMs)} ms` : ''}`
              : lastTimestamp
              ? `Last update: ${lastTimestamp}${totalMs ? ` · ${Math.round(totalMs)} ms` : ''}`
              : 'Press Start Camera or Scan Live to detect objects.'}
            {activeModel ? ` · ${activeModel} (${precision})` : ''}
          </p>
        </div>
        {lastMode && <span className="mode-badge">{lastMode}</span>}
      </div>

      {apiError && (
        <div className="alert-box alert-box--error" role="alert">
          <Info size={20} aria-hidden="true" />
          <span>{apiError}</span>
        </div>
      )}

      {/* Latest Spoken Description */}
      <div className="result-block result-block--highlight">
        <div className="result-block__head">
          <h3>
            <Volume2 size={18} aria-hidden="true" />
            <span>Latest Spoken Output</span>
          </h3>
          {liveAnnouncement && (
            <button
              type="button"
              className="btn-link"
              onClick={() => onSpeakText(liveAnnouncement)}
              aria-label="Speak the latest output again"
            >
              Speak again
            </button>
          )}
        </div>
        <p className="spoken-output">
          {liveAnnouncement || 'No announcements yet. Start scanning, read text, or describe surroundings.'}
        </p>
      </div>

      {/* Detected Objects (Raw YOLO Output) */}
      <div className="result-block">
        <div className="result-block__head">
          <h3>
            <Eye size={18} aria-hidden="true" />
            <span>Detected Objects ({objects.length})</span>
          </h3>
          <span className="tag tag--detected">Direct Detection</span>
        </div>

        {objects.length === 0 ? (
          <>
            <p className="muted-text">
              {isScanning
                ? 'Scanning live — hold an object clearly in view (good light helps).'
                : 'No objects currently detected.'}
            </p>
            <p className="micro-note">
              {openVocabulary ? (
                <>
                  Open-vocabulary <strong>YOLO-World</strong> is active — detects <strong>plate, cup, mug, door, keys, pen, glasses, phone, laptop, chair, table, person</strong>, and custom items configured in Settings.
                </>
              ) : (
                <>
                  Built-in YOLO11 recognizes 80 COCO classes including <strong>person, cup, bottle, bowl, spoon, fork, knife, phone, laptop, book, chair, table</strong>. Enable YOLO-World (see README) or a Vision AI key in Settings for <strong>plates</strong> and custom items.
                </>
              )}
            </p>
          </>
        ) : (
          <>
            <ul className="object-list" aria-label="List of detected objects and camera frame positions">
              {objects.map((obj, idx) => (
                <li key={`${obj.label}-${obj.position}-${idx}`} className="object-item">
                  <div className="object-item__main">
                    <span className="object-name">
                      {obj.display_label || obj.label}
                    </span>
                    <span className={`pos-badge pos-badge--${obj.position}`}>
                      {groupLabel(obj.position)}
                    </span>
                  </div>
                  <div className="object-item__meta">
                    <span>{obj.sentence}</span>
                    <span className="conf-text">
                      {Math.round((obj.confidence || 0) * 100)}% conf.
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <p className="micro-note">
              Positions reflect left, center, or right inside the camera frame — not physical distance.
            </p>
          </>
        )}
      </div>

      {/* OCR Text Results */}
      <div className="result-block">
        <div className="result-block__head">
          <h3>
            <FileText size={18} aria-hidden="true" />
            <span>Recognized Text (OCR)</span>
          </h3>
          <div className="result-block__actions">
            {ocrResult?.has_text && (
              <>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => onSpeakText(ocrResult.text)}
                >
                  Read aloud
                </button>
                <button
                  type="button"
                  className="btn-link"
                  onClick={handleCopyOcr}
                  aria-label="Copy recognized text"
                >
                  {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {ocrResult?.error ? (
          <p className="inline-error">{ocrResult.error}</p>
        ) : ocrResult?.has_text ? (
          <div className="ocr-box">
            <p className="ocr-text">{ocrResult.text}</p>
            <p className="micro-note">
              {ocrResult.word_count} word{ocrResult.word_count === 1 ? '' : 's'} across{' '}
              {ocrResult.line_count} text region{ocrResult.line_count === 1 ? '' : 's'}.
            </p>
          </div>
        ) : (
          <p className="muted-text">
            {ocrResult ? 'No readable text found in the last scan.' : 'Tap "Read Text" to scan books, signs, labels, or screens.'}
          </p>
        )}
      </div>

      {/* Inferred Scene Description */}
      <div className="result-block">
        <div className="result-block__head">
          <h3>
            <Sparkles size={18} aria-hidden="true" />
            <span>Scene Description</span>
          </h3>
          <span className="tag tag--inferred">
            {sceneDescription?.source === 'vision_language_model'
              ? `Inferred · ${sceneDescription.provider || 'Vision AI'}`
              : 'Inferred · Local'}
          </span>
        </div>

        {sceneDescription?.description ? (
          <>
            <p className="scene-text">{sceneDescription.description}</p>
            {sceneDescription.fallback_used && (
              <p className="micro-note warn-text">
                Optional Vision AI was unavailable; fell back to local scene description.
              </p>
            )}
            <p className="micro-note">
              Scene descriptions are inferred summaries and may omit details or misinterpret context.
            </p>
          </>
        ) : (
          <p className="muted-text">
            Tap &ldquo;Describe Scene&rdquo; for a natural summary combining detected objects and visible text.
          </p>
        )}
      </div>
    </section>
  );
}
