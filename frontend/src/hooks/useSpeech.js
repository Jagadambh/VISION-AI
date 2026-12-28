import { useCallback, useEffect, useRef, useState } from 'react';

export function useSpeech({ rate = 1.0, volume = 1.0, voiceURI = '', actionFeedback = true } = {}) {
  const isSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window;

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [lastText, setLastText] = useState('');
  const [voices, setVoices] = useState([]);
  const [error, setError] = useState(null);

  const isSpeakingRef = useRef(false);
  const lastContentRef = useRef('');

  useEffect(() => {
    if (!isSupported) return;
    const synth = window.speechSynthesis;

    const loadVoices = () => {
      const list = synth.getVoices() || [];
      setVoices(list);
    };

    loadVoices();
    synth.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      synth.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [isSupported]);

  useEffect(() => {
    return () => {
      if (isSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isSupported]);

  const stop = useCallback(() => {
    if (!isSupported) return;
    const synth = window.speechSynthesis;
    try {
      if (synth.paused) synth.resume();
      synth.cancel();
    } catch {
      // Ignore browser quirks
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    setIsPaused(false);
  }, [isSupported]);

  const speak = useCallback(
    (text, { interrupt = true, saveAsLast = true, onEnd } = {}) => {
      const cleaned = (text || '').trim();
      if (!cleaned) return false;

      if (saveAsLast) {
        setLastText(cleaned);
        lastContentRef.current = cleaned;
      }

      if (!isSupported) {
        setError('Text-to-speech is not supported in this browser.');
        return false;
      }

      setError(null);
      const synth = window.speechSynthesis;

      try {
        if (interrupt) {
          if (synth.paused) synth.resume();
          synth.cancel();
        }

        const utterance = new SpeechSynthesisUtterance(cleaned);
        utterance.rate = Math.max(0.5, Math.min(2.0, Number(rate) || 1.0));
        utterance.volume = Math.max(0.0, Math.min(1.0, Number(volume)));
        utterance.pitch = 1.0;

        if (voiceURI && voices.length > 0) {
          const match = voices.find((v) => v.voiceURI === voiceURI);
          if (match) {
            utterance.voice = match;
            utterance.lang = match.lang;
          }
        } else if (voices.length > 0) {
          const preferred =
            voices.find((v) => v.default && v.lang.startsWith('en')) ||
            voices.find((v) => v.lang.startsWith('en'));
          if (preferred) {
            utterance.voice = preferred;
            utterance.lang = preferred.lang;
          }
        }

        utterance.onstart = () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
          setIsPaused(false);
        };

        utterance.onpause = () => {
          setIsPaused(true);
        };

        utterance.onresume = () => {
          setIsPaused(false);
        };

        utterance.onend = () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          setIsPaused(false);
          onEnd?.();
        };

        utterance.onerror = (event) => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          setIsPaused(false);
          if (event.error !== 'interrupted' && event.error !== 'canceled') {
            setError(`Speech error: ${event.error}`);
          }
        };

        synth.speak(utterance);
        return true;
      } catch (err) {
        setError(err?.message || 'Could not start speech synthesis.');
        return false;
      }
    },
    [isSupported, rate, volume, voiceURI, voices]
  );

  const announceAction = useCallback(
    (shortText) => {
      if (!actionFeedback || !shortText) return;
      speak(shortText, { interrupt: true, saveAsLast: false });
    },
    [actionFeedback, speak]
  );

  const pause = useCallback(() => {
    if (!isSupported) return;
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking && !synth.paused) {
        synth.pause();
        setIsPaused(true);
      }
    } catch {
      // Some mobile browsers lack pause()
    }
  }, [isSupported]);

  const resume = useCallback(() => {
    if (!isSupported) return;
    try {
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
        setIsPaused(false);
      }
    } catch {
      // Ignore
    }
  }, [isSupported]);

  const togglePause = useCallback(() => {
    if (isPaused) {
      resume();
    } else {
      pause();
    }
  }, [isPaused, pause, resume]);

  const repeat = useCallback(() => {
    const textToRepeat = lastContentRef.current || lastText;
    if (!textToRepeat) {
      speak('There is no previous announcement to repeat.', {
        interrupt: true,
        saveAsLast: false,
      });
      return false;
    }
    return speak(textToRepeat, { interrupt: true, saveAsLast: true });
  }, [lastText, speak]);

  return {
    isSupported,
    isSpeaking,
    isSpeakingRef,
    isPaused,
    lastText,
    voices,
    error,
    speak,
    announceAction,
    pause,
    resume,
    togglePause,
    stop,
    repeat,
  };
}
