import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'visionmate_settings_v1';

export const DEFAULT_SETTINGS = {
  confidence: 0.3,
  ocrConfidence: 0.3,
  precision: 'balanced', // 'fast' | 'balanced' | 'high'
  stabilizeDetections: true,
  scanIntervalMs: 1800,
  speechCooldownSec: 5,
  speechRate: 1.0,
  speechVolume: 1.0,
  voiceURI: '',
  highContrast: false,
  fontSize: 'normal', // 'normal' | 'large' | 'xlarge'
  actionFeedback: true,
  hapticsEnabled: true,
  autoScanOnCameraStart: true,
  autoSpeakUpload: true,
  showOverlays: true,
  useVlm: false,
  apiUrlOverride: '',
};

function loadInitialSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(loadInitialSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  }, [settings]);

  // Apply accessibility classes to document root for high contrast & font scaling
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('high-contrast', Boolean(settings.highContrast));
    root.dataset.fontSize = settings.fontSize || 'normal';
  }, [settings.highContrast, settings.fontSize]);

  const updateSetting = useCallback((key, value) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  return {
    settings,
    updateSetting,
    resetSettings,
  };
}
