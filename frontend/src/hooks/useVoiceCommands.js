import { useCallback, useEffect, useRef, useState } from 'react';

const COMMAND_RULES = [
  {
    id: 'stop_speaking',
    patterns: [
      /\bstop speaking\b/,
      /\bstop talking\b/,
      /\bbe quiet\b/,
      /\bsilence\b/,
      /\bquiet\b/,
      /\bmute\b/,
      /\bshut up\b/,
    ],
  },
  {
    id: 'repeat',
    patterns: [/\brepeat\b/, /\bsay that again\b/, /\bsay again\b/, /\bwhat did you say\b/],
  },
  {
    id: 'what_in_front',
    patterns: [
      /\bwhat is in front\b/,
      /\bwhat's in front\b/,
      /\bin front of me\b/,
      /\bahead of me\b/,
      /\bwhat is ahead\b/,
    ],
  },
  {
    id: 'read_text',
    patterns: [/\bread text\b/, /\bread this\b/, /\bscan text\b/, /\bread the sign\b/, /\bread document\b/, /\bocr\b/],
  },
  {
    id: 'describe_surroundings',
    patterns: [
      /\bdescribe surroundings\b/,
      /\bdescribe the scene\b/,
      /\bdescribe scene\b/,
      /\bdescribe around\b/,
      /\bdescribe what you see\b/,
      /\bdescribe\b/,
    ],
  },
  {
    id: 'stop_scanning',
    patterns: [/\bstop scanning\b/, /\bpause scanning\b/, /\bstop scan\b/, /\bpause scan\b/],
  },
  {
    id: 'scan_surroundings',
    patterns: [/\bscan surroundings\b/, /\bstart scanning\b/, /\bscan around\b/, /\bstart scan\b/, /\bscan\b/],
  },
  {
    id: 'switch_camera',
    patterns: [/\bswitch camera\b/, /\bflip camera\b/, /\bchange camera\b/, /\brear camera\b/, /\bfront camera\b/],
  },
  {
    id: 'start_camera',
    patterns: [/\bstart camera\b/, /\bopen camera\b/, /\bturn on camera\b/, /\bturn on the camera\b/, /\bstart the camera\b/],
  },
  {
    id: 'stop_camera',
    patterns: [/\bstop camera\b/, /\bclose camera\b/, /\bturn off camera\b/, /\bturn off the camera\b/, /\bstop the camera\b/],
  },
];

export function matchVoiceCommand(transcript) {
  const normalized = (transcript || '').toLowerCase().replace(/[^\w\s']/g, ' ').trim();
  if (!normalized) return null;

  for (const rule of COMMAND_RULES) {
    if (rule.patterns.some((rx) => rx.test(normalized))) {
      return rule.id;
    }
  }
  return null;
}

export function useVoiceCommands({ onCommand, isSpeakingRef }) {
  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  const isSupported = Boolean(SpeechRecognitionCtor);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [lastCommand, setLastCommand] = useState('');
  const [error, setError] = useState(null);

  const recognitionRef = useRef(null);
  const wantsListeningRef = useRef(false);
  const onCommandRef = useRef(onCommand);
  const lastTriggerRef = useRef({ id: '', time: 0 });

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const stopListening = useCallback(() => {
    wantsListeningRef.current = false;
    setIsListening(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
  }, []);

  const startListening = useCallback(() => {
    if (!isSupported) {
      setError('Voice recognition is not supported in this browser. Use the visible command buttons below.');
      return false;
    }

    setError(null);
    wantsListeningRef.current = true;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = 'en-US';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
      setError(null);
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const phrase = result[0]?.transcript || '';
        if (result.isFinal) {
          setTranscript(phrase.trim());
          const cmd = matchVoiceCommand(phrase);
          if (cmd) {
            // Avoid triggering self-echo while TTS speaks unless user says "stop speaking"
            if (isSpeakingRef?.current && cmd !== 'stop_speaking') {
              continue;
            }
            const now = Date.now();
            if (
              lastTriggerRef.current.id === cmd &&
              now - lastTriggerRef.current.time < 1500
            ) {
              continue;
            }
            lastTriggerRef.current = { id: cmd, time: now };
            setLastCommand(cmd);
            onCommandRef.current?.(cmd, phrase.trim());
          }
        } else {
          interim += phrase;
        }
      }
      if (interim.trim()) {
        setTranscript(interim.trim());
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        wantsListeningRef.current = false;
        setIsListening(false);
        setError('Microphone permission was denied. Allow microphone access or use the command buttons.');
        return;
      }
      setError(`Voice recognition error: ${event.error}`);
    };

    recognition.onend = () => {
      if (wantsListeningRef.current) {
        // Restart gently on browsers that end continuous sessions automatically
        setTimeout(() => {
          if (wantsListeningRef.current && recognitionRef.current === recognition) {
            try {
              recognition.start();
            } catch {
              setIsListening(false);
            }
          }
        }, 350);
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
      return true;
    } catch (err) {
      setError(err?.message || 'Unable to start voice recognition.');
      wantsListeningRef.current = false;
      setIsListening(false);
      return false;
    }
  }, [isSupported, SpeechRecognitionCtor, isSpeakingRef]);

  const toggleListening = useCallback(() => {
    if (isListening || wantsListeningRef.current) {
      stopListening();
      return false;
    }
    return startListening();
  }, [isListening, startListening, stopListening]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  return {
    isSupported,
    isListening,
    transcript,
    lastCommand,
    error,
    startListening,
    stopListening,
    toggleListening,
  };
}
