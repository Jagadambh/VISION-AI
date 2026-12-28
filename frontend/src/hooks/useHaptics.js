import { useCallback } from 'react';

const PATTERNS = {
  tap: [25],
  success: [35, 50, 35],
  scan: [20, 40, 20],
  alert: [80, 60, 80],
  error: [140, 60, 140],
};

export function useHaptics(enabled = true) {
  const supported =
    typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  const vibrate = useCallback(
    (type = 'tap') => {
      if (!enabled || !supported) return;
      try {
        const pattern = PATTERNS[type] || PATTERNS.tap;
        navigator.vibrate(pattern);
      } catch {
        // Ignore vibration restrictions on some browsers
      }
    },
    [enabled, supported]
  );

  return { supported, vibrate };
}
