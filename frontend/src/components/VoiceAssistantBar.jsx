import React from 'react';
import { Mic, MicOff, VolumeX } from 'lucide-react';

const QUICK_COMMANDS = [
  { id: 'start_camera', label: 'Start camera' },
  { id: 'stop_camera', label: 'Stop camera' },
  { id: 'scan_surroundings', label: 'Scan surroundings' },
  { id: 'what_in_front', label: 'What is in front?' },
  { id: 'read_text', label: 'Read text' },
  { id: 'describe_surroundings', label: 'Describe surroundings' },
  { id: 'repeat', label: 'Repeat' },
  { id: 'stop_speaking', label: 'Stop speaking' },
];

export function VoiceAssistantBar({
  isSupported,
  isListening,
  transcript,
  lastCommand,
  error,
  onToggleListening,
  onRunCommand,
}) {
  return (
    <section
      className={`card voice-card ${isListening ? 'voice-card--active' : ''}`}
      aria-label="Voice assistant and quick commands"
    >
      <div className="voice-header">
        <div className="voice-status">
          <span className={`voice-dot ${isListening ? 'is-on' : ''}`} aria-hidden="true" />
          <div>
            <h2>Voice Assistant</h2>
            <p className="muted-text">
              {!isSupported
                ? 'Speech recognition is unavailable in this browser. Tap any command button below.'
                : isListening
                ? 'Listening for commands like "Read text" or "What is in front of me?"'
                : 'Enable the microphone or tap a quick command below.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          className={`btn ${isListening ? 'btn--danger' : 'btn--cyan'} btn--sm`}
          onClick={onToggleListening}
          disabled={!isSupported}
          aria-pressed={isListening}
        >
          {isListening ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
          <span>{isListening ? 'Stop Mic' : 'Start Mic'}</span>
        </button>
      </div>

      {(transcript || lastCommand) && (
        <div className="voice-transcript" aria-live="polite">
          {transcript && (
            <span>
              <strong>Heard:</strong> “{transcript}”
            </span>
          )}
          {lastCommand && (
            <span className="command-badge">
              Action: {lastCommand.replace(/_/g, ' ')}
            </span>
          )}
        </div>
      )}

      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}

      <div className="quick-commands" role="group" aria-label="Visible command alternatives">
        {QUICK_COMMANDS.map((cmd) => (
          <button
            key={cmd.id}
            type="button"
            className={`chip-btn ${cmd.id === 'stop_speaking' ? 'chip-btn--stop' : ''}`}
            onClick={() => onRunCommand(cmd.id)}
          >
            {cmd.id === 'stop_speaking' && <VolumeX size={15} aria-hidden="true" />}
            <span>{cmd.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
