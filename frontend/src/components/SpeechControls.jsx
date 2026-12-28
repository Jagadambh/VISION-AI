import React from 'react';
import { Pause, Play, RotateCcw, Square, Volume2 } from 'lucide-react';

export function SpeechControls({
  isSupported,
  isSpeaking,
  isPaused,
  hasLastText,
  speechRate,
  speechVolume,
  onRepeat,
  onTogglePause,
  onStop,
  onChangeRate,
  onChangeVolume,
}) {
  return (
    <section className="card speech-bar" aria-label="Speech playback controls">
      <div className="speech-bar__buttons">
        <button
          type="button"
          className="speech-btn speech-btn--cyan"
          onClick={onRepeat}
          disabled={!isSupported || (!hasLastText && !isSpeaking)}
          aria-label="Repeat last spoken description"
        >
          <RotateCcw size={20} aria-hidden="true" />
          <span>Repeat Text</span>
        </button>

        <button
          type="button"
          className="speech-btn speech-btn--secondary"
          onClick={onTogglePause}
          disabled={!isSupported || (!isSpeaking && !isPaused)}
          aria-label={isPaused ? 'Resume speech' : 'Pause speech'}
        >
          {isPaused ? <Play size={20} aria-hidden="true" /> : <Pause size={20} aria-hidden="true" />}
          <span>{isPaused ? 'Resume' : 'Pause Speech'}</span>
        </button>

        <button
          type="button"
          className="speech-btn speech-btn--danger"
          onClick={onStop}
          disabled={!isSupported || (!isSpeaking && !isPaused)}
          aria-label="Stop speech immediately"
        >
          <Square size={20} aria-hidden="true" />
          <span>Stop Speech</span>
        </button>
      </div>

      <div className="speech-sliders">
        <label className="slider-control">
          <span className="slider-label">
            <span>Speed</span>
            <strong>{Number(speechRate).toFixed(1)}×</strong>
          </span>
          <input
            type="range"
            min="0.6"
            max="1.8"
            step="0.1"
            value={speechRate}
            onChange={(e) => onChangeRate(Number(e.target.value))}
            aria-label="Speech speed"
          />
        </label>

        <label className="slider-control">
          <span className="slider-label">
            <span>
              <Volume2 size={14} aria-hidden="true" /> Volume
            </span>
            <strong>{Math.round(Number(speechVolume) * 100)}%</strong>
          </span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={speechVolume}
            onChange={(e) => onChangeVolume(Number(e.target.value))}
            aria-label="Speech volume"
          />
        </label>
      </div>

      {!isSupported && (
        <p className="inline-error" role="alert">
          Text-to-speech is not supported by this browser. Try Chrome, Edge, or Safari.
        </p>
      )}
    </section>
  );
}
