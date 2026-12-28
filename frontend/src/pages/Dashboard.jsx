import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActionControls } from '../components/ActionControls';
import { CameraView } from '../components/CameraView';
import { DetectionPanel } from '../components/DetectionPanel';
import { Header } from '../components/Header';
import { SafetyNotice } from '../components/SafetyNotice';
import { SettingsPanel } from '../components/SettingsPanel';
import { SpeechControls } from '../components/SpeechControls';
import { VoiceAssistantBar } from '../components/VoiceAssistantBar';
import { useCamera } from '../hooks/useCamera';
import { useHaptics } from '../hooks/useHaptics';
import { useSettings } from '../hooks/useSettings';
import { useSpeech } from '../hooks/useSpeech';
import { useVoiceCommands } from '../hooks/useVoiceCommands';
import { AnnouncementManager } from '../services/announcementManager';
import { DetectionStabilizer } from '../services/detectionStabilizer';
import {
  analyzeImage,
  checkHealth,
  detectObjects,
  readText,
  setSavedApiUrl,
  updateCustomClasses,
} from '../services/api';

function formatTimeNow() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function Dashboard() {
  const { settings, updateSetting, resetSettings } = useSettings();
  const { supported: hapticsSupported, vibrate } = useHaptics(settings.hapticsEnabled);

  const camera = useCamera();
  const speech = useSpeech({
    rate: settings.speechRate,
    volume: settings.speechVolume,
    voiceURI: settings.voiceURI,
    actionFeedback: settings.actionFeedback,
  });

  const [backendStatus, setBackendStatus] = useState('checking');
  const [vlmInfo, setVlmInfo] = useState({ configured: false, provider: null });
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [isScanning, setIsScanning] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [apiError, setApiError] = useState(null);
  const [scanCount, setScanCount] = useState(0);
  const [activeModel, setActiveModel] = useState('');
  const [openVocabulary, setOpenVocabulary] = useState(false);

  const [objects, setObjects] = useState([]);
  const [ocrResult, setOcrResult] = useState(null);
  const [sceneDescription, setSceneDescription] = useState(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [lastMode, setLastMode] = useState('');
  const [lastTimestamp, setLastTimestamp] = useState('');
  const [totalMs, setTotalMs] = useState(null);

  const [uploadedFile, setUploadedFile] = useState(null);
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState('');

  const [installPromptEvent, setInstallPromptEvent] = useState(null);

  const announcementMgrRef = useRef(new AnnouncementManager());
  const stabilizerRef = useRef(new DetectionStabilizer());
  const inFlightRef = useRef(false);
  const activeAbortRef = useRef(null);
  const scanTimerRef = useRef(null);
  const isScanningRef = useRef(false);
  const settingsRef = useRef(settings);
  const runFirstScanThenLoopRef = useRef(null);
  const announceActionRef = useRef(speech.announceAction);

  useEffect(() => {
    announceActionRef.current = speech.announceAction;
  }, [speech.announceAction]);

  useEffect(() => {
    settingsRef.current = settings;
    setSavedApiUrl(settings.apiUrlOverride);
  }, [settings]);

  useEffect(() => {
    isScanningRef.current = isScanning;
  }, [isScanning]);

  // Capture PWA install prompt on Android Chrome / Edge
  useEffect(() => {
    const handler = (event) => {
      event.preventDefault();
      setInstallPromptEvent(event);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = useCallback(async () => {
    if (!installPromptEvent) return;
    vibrate('tap');
    installPromptEvent.prompt();
    try {
      await installPromptEvent.userChoice;
    } catch {
      // Ignore
    }
    setInstallPromptEvent(null);
  }, [installPromptEvent, vibrate]);

  // Clean up object preview URL on change/unmount
  useEffect(() => {
    return () => {
      if (uploadedPreviewUrl) {
        URL.revokeObjectURL(uploadedPreviewUrl);
      }
    };
  }, [uploadedPreviewUrl]);

  const verifyBackendHealth = useCallback(async ({ announce = false } = {}) => {
    setBackendStatus('checking');
    try {
      const res = await checkHealth({
        baseUrlOverride: settingsRef.current.apiUrlOverride,
      });
      if (res?.ok) {
        setBackendStatus('online');
        setVlmInfo(res.vlm || { configured: false, provider: null });
        if (res.models?.yolo?.model_name) {
          setActiveModel(res.models.yolo.model_name);
        }
        setOpenVocabulary(Boolean(res.models?.yolo?.open_vocabulary));
        if (announce) {
          announceActionRef.current('Backend connected and ready.');
        }
      } else {
        setBackendStatus('offline');
        if (announce) {
          announceActionRef.current('Backend returned an unexpected status.');
        }
      }
    } catch {
      setBackendStatus('offline');
      if (announce) {
        announceActionRef.current('Backend is offline. Please start the Flask server.');
      }
    }
  }, []);

  useEffect(() => {
    verifyBackendHealth();
  }, [verifyBackendHealth]);

  const stopScanning = useCallback(
    ({ silent = false } = {}) => {
      isScanningRef.current = false;
      setIsScanning(false);
      if (scanTimerRef.current) {
        clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      if (activeAbortRef.current) {
        activeAbortRef.current.abort();
        activeAbortRef.current = null;
      }
      inFlightRef.current = false;
      setIsBusy(false);
      setBusyLabel('');
      if (!silent) {
        vibrate('tap');
        speech.announceAction('Scanning paused.');
      }
    },
    [speech, vibrate]
  );

  const clearUploadedPreview = useCallback(() => {
    if (uploadedPreviewUrl) {
      URL.revokeObjectURL(uploadedPreviewUrl);
    }
    setUploadedPreviewUrl('');
    setUploadedFile(null);
  }, [uploadedPreviewUrl]);

  const publishAnnouncement = useCallback(
    (text, { speakNow = true } = {}) => {
      if (!text) return;
      setLiveAnnouncement(text);
      if (speakNow) {
        speech.speak(text, { interrupt: true, saveAsLast: true });
      }
    },
    [speech]
  );

  const handleStartCamera = useCallback(async ({ autoScan = null } = {}) => {
    vibrate('tap');
    clearUploadedPreview();
    setApiError(null);
    const result = await camera.startCamera();
    if (result.ok) {
      vibrate('success');
      const shouldAutoScan =
        autoScan !== null ? autoScan : settingsRef.current.autoScanOnCameraStart;
      if (shouldAutoScan) {
        announcementMgrRef.current.reset();
        stabilizerRef.current.reset();
        isScanningRef.current = true;
        setIsScanning(true);
        setScanCount(0);
        speech.announceAction('Camera started. Scanning surroundings.');
        // Trigger immediate first scan as soon as a valid video frame arrives
        setTimeout(() => {
          if (isScanningRef.current) {
            runFirstScanThenLoopRef.current?.();
          }
        }, 250);
      } else {
        speech.announceAction('Camera started.');
      }
    } else {
      vibrate('error');
      speech.speak(result.error || 'Could not start camera.', {
        interrupt: true,
        saveAsLast: false,
      });
    }
    return result;
  }, [camera, clearUploadedPreview, speech, vibrate]);

  const handleStopCamera = useCallback(() => {
    stopScanning({ silent: true });
    camera.stopCamera();
    vibrate('tap');
    speech.announceAction('Camera stopped.');
  }, [camera, speech, stopScanning, vibrate]);

  const handleSwitchCamera = useCallback(async () => {
    vibrate('tap');
    const res = await camera.switchCamera();
    if (res?.ok) {
      const msg =
        res.facingMode === 'environment'
          ? 'Switched to rear camera.'
          : res.facingMode === 'user'
          ? 'Switched to front camera.'
          : 'Switched camera.';
      speech.announceAction(msg);
    } else if (res?.error) {
      vibrate('error');
      speech.speak(res.error, { interrupt: true, saveAsLast: false });
    }
  }, [camera, speech, vibrate]);

  // Grab either currently uploaded image OR a fresh camera frame
  const getTargetImage = useCallback(
    async ({ maxWidth = 800, quality = 0.78 } = {}) => {
      if (uploadedFile) {
        return uploadedFile;
      }
      if (!camera.isActive) {
        const msg = 'Please start the camera or upload an image first.';
        setApiError(msg);
        speech.speak(msg, { interrupt: true, saveAsLast: false });
        vibrate('alert');
        return null;
      }
      const blob = await camera.captureFrame(maxWidth, quality);
      if (!blob) {
        const msg = 'Camera frame is not ready yet. Please try again in a moment.';
        setApiError(msg);
        speech.speak(msg, { interrupt: true, saveAsLast: false });
        return null;
      }
      return blob;
    },
    [camera, speech, uploadedFile, vibrate]
  );

  // Single object-detection scan cycle (used by real-time loop & "What is in front of me?")
  const runDetectOnce = useCallback(
    async ({ forceSpeak = false, filterCenter = false, showSpinner = false } = {}) => {
      if (inFlightRef.current) return false;
      const captureWidth = settingsRef.current.precision === 'high' ? 1280 : settingsRef.current.precision === 'fast' ? 720 : 960;
      const captureQuality = settingsRef.current.precision === 'fast' ? 0.76 : 0.85;
      const blob = await camera.captureFrame(captureWidth, captureQuality);
      if (!blob) {
        return false;
      }

      inFlightRef.current = true;
      const controller = new AbortController();
      activeAbortRef.current = controller;

      if (forceSpeak || showSpinner) {
        setIsBusy(true);
        setBusyLabel(
          filterCenter
            ? 'Checking what is in front…'
            : showSpinner
            ? 'Detecting objects…'
            : 'Scanning frame…'
        );
      }

      try {
        const data = await detectObjects(blob, {
          confidence: settingsRef.current.confidence,
          precision: settingsRef.current.precision,
          signal: controller.signal,
          baseUrlOverride: settingsRef.current.apiUrlOverride,
        });

        setBackendStatus('online');
        setApiError(null);
        if (data.model) setActiveModel(data.model);
        if (typeof data.open_vocabulary === 'boolean') {
          setOpenVocabulary(data.open_vocabulary);
        }

        const rawObjects = data.objects || [];
        const finalObjects =
          !forceSpeak && !filterCenter && settingsRef.current.stabilizeDetections
            ? stabilizerRef.current.update(rawObjects)
            : rawObjects;

        setObjects(finalObjects);
        setScanCount((prev) => prev + 1);
        setLastMode(filterCenter ? 'Center Check' : 'Live Object Scan');
        setLastTimestamp(formatTimeNow());
        setTotalMs(data.total_ms || data.inference_ms || null);

        if (filterCenter) {
          const centerObjects = rawObjects.filter((o) => o.position === 'center');
          const msg =
            centerObjects.length > 0
              ? centerObjects
                  .slice(0, 3)
                  .map((o) => o.sentence)
                  .join(' ')
              : rawObjects.length
              ? 'No objects are directly in the center of the frame. ' + (data.summary || '')
              : 'No common objects were detected in front of you.';
          publishAnnouncement(msg, { speakNow: true });
          vibrate('success');
        } else if (forceSpeak) {
          publishAnnouncement(data.summary || 'No objects detected.', { speakNow: true });
          vibrate('success');
        } else {
          const nextSpeech = announcementMgrRef.current.getAnnouncement(
            finalObjects,
            settingsRef.current.speechCooldownSec,
            3
          );
          if (nextSpeech) {
            publishAnnouncement(nextSpeech, { speakNow: true });
            vibrate('scan');
          }
        }
        return true;
      } catch (err) {
        if (!err.isAbort) {
          setApiError(err.message);
          if (err.status === undefined) setBackendStatus('offline');
          if (forceSpeak) {
            speech.speak(err.message, { interrupt: true, saveAsLast: false });
          }
        }
        return false;
      } finally {
        if (activeAbortRef.current === controller) {
          activeAbortRef.current = null;
        }
        inFlightRef.current = false;
        if (forceSpeak || showSpinner) {
          setIsBusy(false);
          setBusyLabel('');
        }
      }
    },
    [camera, publishAnnouncement, speech, vibrate]
  );

  // Schedule non-overlapping real-time scans
  const scheduleNextScan = useCallback(
    (delayMs) => {
      if (!isScanningRef.current) return;
      if (scanTimerRef.current) clearTimeout(scanTimerRef.current);

      const waitMs =
        typeof delayMs === 'number' ? delayMs : Math.max(800, settingsRef.current.scanIntervalMs);

      scanTimerRef.current = setTimeout(async () => {
        if (!isScanningRef.current) return;
        const ran = await runDetectOnce({ forceSpeak: false, showSpinner: false });
        if (isScanningRef.current) {
          // If the camera frame wasn't ready yet, retry quickly instead of waiting full interval
          scheduleNextScan(ran ? undefined : 450);
        }
      }, waitMs);
    },
    [runDetectOnce]
  );

  const runFirstScanThenLoop = useCallback(async () => {
    if (!isScanningRef.current) return;
    // Wait briefly up to ~2.5s if the webcam is still warming up
    for (let attempt = 0; attempt < 6; attempt += 1) {
      if (!isScanningRef.current) return;
      const ran = await runDetectOnce({ forceSpeak: true, showSpinner: true });
      if (ran) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    if (isScanningRef.current) {
      scheduleNextScan();
    }
  }, [runDetectOnce, scheduleNextScan]);

  useEffect(() => {
    runFirstScanThenLoopRef.current = runFirstScanThenLoop;
  }, [runFirstScanThenLoop]);

  const startScanning = useCallback(async () => {
    setApiError(null);
    if (!camera.isActive) {
      await handleStartCamera({ autoScan: true });
      return;
    }
    clearUploadedPreview();
    announcementMgrRef.current.reset();
    stabilizerRef.current.reset();
    isScanningRef.current = true;
    setIsScanning(true);
    setScanCount(0);
    vibrate('scan');
    speech.announceAction('Live scanning started.');
    // Run the first detection IMMEDIATELY instead of waiting a full interval
    runFirstScanThenLoop();
  }, [camera.isActive, clearUploadedPreview, handleStartCamera, runFirstScanThenLoop, speech, vibrate]);

  const handleToggleScan = useCallback(() => {
    if (isScanning) {
      stopScanning();
    } else {
      startScanning();
    }
  }, [isScanning, startScanning, stopScanning]);

  const handleWhatInFront = useCallback(async () => {
    if (uploadedFile) {
      // Reuse uploaded image detection for center query
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setIsBusy(true);
      setBusyLabel('Checking uploaded image…');
      try {
        const data = await detectObjects(uploadedFile, {
          confidence: settingsRef.current.confidence,
          precision: settingsRef.current.precision,
          baseUrlOverride: settingsRef.current.apiUrlOverride,
        });
        setObjects(data.objects || []);
        const centerObjects = (data.objects || []).filter((o) => o.position === 'center');
        const msg =
          centerObjects.length > 0
            ? centerObjects.slice(0, 3).map((o) => o.sentence).join(' ')
            : data.summary || 'No objects detected in the center of the image.';
        setLastMode('Center Check');
        setLastTimestamp(formatTimeNow());
        publishAnnouncement(msg, { speakNow: true });
      } catch (err) {
        setApiError(err.message);
        speech.speak(err.message, { interrupt: true, saveAsLast: false });
      } finally {
        inFlightRef.current = false;
        setIsBusy(false);
        setBusyLabel('');
      }
      return;
    }

    if (!camera.isActive) {
      const started = await handleStartCamera({ autoScan: false });
      if (!started?.ok) return;
      await new Promise((r) => setTimeout(r, 450));
    }
    await runDetectOnce({ forceSpeak: true, filterCenter: true });
  }, [camera.isActive, handleStartCamera, publishAnnouncement, runDetectOnce, speech, uploadedFile]);

  const handleReadText = useCallback(async () => {
    stopScanning({ silent: true });
    if (inFlightRef.current) return;

    const image = await getTargetImage({ maxWidth: 1600, quality: 0.92 });
    if (!image) return;

    vibrate('tap');
    speech.announceAction('Reading text.');
    inFlightRef.current = true;
    setIsBusy(true);
    setBusyLabel('Reading text with OCR…');
    setApiError(null);

    try {
      const data = await readText(image, {
        ocrConfidence: settingsRef.current.ocrConfidence,
        baseUrlOverride: settingsRef.current.apiUrlOverride,
      });
      setBackendStatus('online');
      if (!uploadedFile) {
        setObjects([]);
      }
      setOcrResult(data);
      setLastMode('OCR Text Reading');
      setLastTimestamp(formatTimeNow());
      setTotalMs(data.total_ms || data.inference_ms || null);
      vibrate('success');
      publishAnnouncement(data.spoken_summary, { speakNow: true });
    } catch (err) {
      setApiError(err.message);
      if (err.status === undefined) setBackendStatus('offline');
      vibrate('error');
      speech.speak(err.message, { interrupt: true, saveAsLast: false });
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
      setBusyLabel('');
    }
  }, [getTargetImage, publishAnnouncement, speech, stopScanning, uploadedFile, vibrate]);

  const handleDescribeScene = useCallback(async () => {
    stopScanning({ silent: true });
    if (inFlightRef.current) return;

    const image = await getTargetImage({ maxWidth: 1280, quality: 0.88 });
    if (!image) return;

    vibrate('tap');
    speech.announceAction('Describing surroundings.');
    inFlightRef.current = true;
    setIsBusy(true);
    setBusyLabel('Analyzing scene and text…');
    setApiError(null);

    try {
      const data = await analyzeImage(image, {
        confidence: settingsRef.current.confidence,
        ocrConfidence: settingsRef.current.ocrConfidence,
        precision: settingsRef.current.precision,
        includeOcr: true,
        includeScene: true,
        useVlm: settingsRef.current.useVlm,
        baseUrlOverride: settingsRef.current.apiUrlOverride,
      });
      setBackendStatus('online');
      setObjects(data.objects || []);
      setOcrResult(data.ocr || null);
      setSceneDescription(data.scene_description || null);
      setLastMode('Scene Description');
      setLastTimestamp(formatTimeNow());
      setTotalMs(data.total_ms || null);
      vibrate('success');
      publishAnnouncement(data.spoken_summary, { speakNow: true });
    } catch (err) {
      setApiError(err.message);
      if (err.status === undefined) setBackendStatus('offline');
      vibrate('error');
      speech.speak(err.message, { interrupt: true, saveAsLast: false });
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
      setBusyLabel('');
    }
  }, [getTargetImage, publishAnnouncement, speech, stopScanning, uploadedFile, vibrate]);

  const handleUploadFile = useCallback(
    async (file) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        const msg = 'Please select a valid image file (JPEG, PNG, or WebP).';
        setApiError(msg);
        speech.speak(msg, { interrupt: true, saveAsLast: false });
        return;
      }

      stopScanning({ silent: true });
      if (uploadedPreviewUrl) {
        URL.revokeObjectURL(uploadedPreviewUrl);
      }
      const nextUrl = URL.createObjectURL(file);
      setUploadedFile(file);
      setUploadedPreviewUrl(nextUrl);
      setApiError(null);

      if (inFlightRef.current) return;
      vibrate('tap');
      speech.announceAction('Analyzing uploaded image.');
      inFlightRef.current = true;
      setIsBusy(true);
      setBusyLabel('Analyzing uploaded image (YOLO + OCR)…');

      try {
        const data = await analyzeImage(file, {
          confidence: settingsRef.current.confidence,
          ocrConfidence: settingsRef.current.ocrConfidence,
          precision: settingsRef.current.precision,
          includeOcr: true,
          includeScene: true,
          useVlm: settingsRef.current.useVlm,
          baseUrlOverride: settingsRef.current.apiUrlOverride,
        });
        setBackendStatus('online');
        setObjects(data.objects || []);
        setOcrResult(data.ocr || null);
        setSceneDescription(data.scene_description || null);
        setLastMode('Uploaded Image');
        setLastTimestamp(formatTimeNow());
        setTotalMs(data.total_ms || null);
        vibrate('success');
        publishAnnouncement(data.spoken_summary, {
          speakNow: settingsRef.current.autoSpeakUpload,
        });
      } catch (err) {
        setApiError(err.message);
        if (err.status === undefined) setBackendStatus('offline');
        vibrate('error');
        speech.speak(err.message, { interrupt: true, saveAsLast: false });
      } finally {
        inFlightRef.current = false;
        setIsBusy(false);
        setBusyLabel('');
      }
    },
    [publishAnnouncement, speech, stopScanning, uploadedPreviewUrl, vibrate]
  );

  // Unified handler for voice commands & visible quick-command chips
  const handleCommand = useCallback(
    (cmd) => {
      switch (cmd) {
        case 'start_camera':
          handleStartCamera();
          break;
        case 'stop_camera':
          handleStopCamera();
          break;
        case 'switch_camera':
          handleSwitchCamera();
          break;
        case 'scan_surroundings':
          startScanning();
          break;
        case 'stop_scanning':
          stopScanning();
          break;
        case 'read_text':
          handleReadText();
          break;
        case 'describe_surroundings':
          handleDescribeScene();
          break;
        case 'what_in_front':
          handleWhatInFront();
          break;
        case 'repeat':
          vibrate('tap');
          speech.repeat();
          break;
        case 'stop_speaking':
          vibrate('tap');
          speech.stop();
          break;
        default:
          break;
      }
    },
    [
      handleDescribeScene,
      handleReadText,
      handleStartCamera,
      handleStopCamera,
      handleSwitchCamera,
      handleWhatInFront,
      speech,
      startScanning,
      stopScanning,
      vibrate,
    ]
  );

  const voice = useVoiceCommands({
    onCommand: handleCommand,
    isSpeakingRef: speech.isSpeakingRef,
  });

  const handleToggleVoice = useCallback(() => {
    vibrate('tap');
    const started = voice.toggleListening();
    if (voice.isSupported) {
      speech.announceAction(started ? 'Voice assistant listening.' : 'Voice assistant stopped.');
    } else {
      speech.speak('Voice recognition is unavailable in this browser. Use the visible command buttons.', {
        interrupt: true,
        saveAsLast: false,
      });
    }
  }, [speech, vibrate, voice]);

  // Accessible keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event) => {
      if (settingsOpen) return;
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 's') {
        event.preventDefault();
        handleToggleScan();
      } else if (key === 'r') {
        event.preventDefault();
        handleReadText();
      } else if (key === 'd') {
        event.preventDefault();
        handleDescribeScene();
      } else if (key === ' ' && tag !== 'button') {
        event.preventDefault();
        speech.repeat();
      } else if (key === 'escape') {
        speech.stop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDescribeScene, handleReadText, handleToggleScan, settingsOpen, speech]);

  // Cleanup scan timers on unmount
  useEffect(() => {
    return () => {
      if (scanTimerRef.current) clearTimeout(scanTimerRef.current);
      if (activeAbortRef.current) activeAbortRef.current.abort();
    };
  }, []);

  return (
    <div className="vm-app">
      <a href="#main-content" className="skip-link">
        Skip to main controls
      </a>

      <Header
        backendStatus={backendStatus}
        onRetryHealth={() => verifyBackendHealth({ announce: true })}
        highContrast={settings.highContrast}
        onToggleHighContrast={() => {
          const next = !settings.highContrast;
          updateSetting('highContrast', next);
          vibrate('tap');
          speech.announceAction(next ? 'High contrast mode enabled.' : 'Standard dark theme enabled.');
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        canInstallPwa={Boolean(installPromptEvent)}
        onInstallPwa={handleInstallPwa}
      />

      <main id="main-content" className="vm-main">
        <div className="vm-grid">
          {/* Primary Column: Camera & Accessible Actions */}
          <div className="vm-col vm-col--primary">
            <CameraView
              videoRef={camera.videoRef}
              isCameraActive={camera.isActive}
              isCameraStarting={camera.isStarting}
              cameraError={camera.error}
              facingMode={camera.facingMode}
              uploadedPreviewUrl={uploadedPreviewUrl}
              onClearUploadedPreview={clearUploadedPreview}
              onStartCamera={handleStartCamera}
              isScanning={isScanning}
              isBusy={isBusy}
              busyLabel={busyLabel}
              objects={objects}
              ocrLines={ocrResult?.lines || []}
              showOverlays={settings.showOverlays}
              lastMode={lastMode === 'Live Object Scan' ? 'detect' : lastMode}
            />

            <ActionControls
              isCameraActive={camera.isActive}
              isCameraStarting={camera.isStarting}
              isScanning={isScanning}
              isBusy={isBusy}
              isListening={voice.isListening}
              onStartCamera={handleStartCamera}
              onStopCamera={handleStopCamera}
              onSwitchCamera={handleSwitchCamera}
              onToggleScan={handleToggleScan}
              onReadText={handleReadText}
              onDescribeScene={handleDescribeScene}
              onToggleVoice={handleToggleVoice}
              onUploadFile={handleUploadFile}
            />

            <VoiceAssistantBar
              isSupported={voice.isSupported}
              isListening={voice.isListening}
              transcript={voice.transcript}
              lastCommand={voice.lastCommand}
              error={voice.error}
              onToggleListening={handleToggleVoice}
              onRunCommand={handleCommand}
            />
          </div>

          {/* Secondary Column: Results & Speech Controls */}
          <div className="vm-col vm-col--secondary">
            <SpeechControls
              isSupported={speech.isSupported}
              isSpeaking={speech.isSpeaking}
              isPaused={speech.isPaused}
              hasLastText={Boolean(speech.lastText)}
              speechRate={settings.speechRate}
              speechVolume={settings.speechVolume}
              onRepeat={() => {
                vibrate('tap');
                speech.repeat();
              }}
              onTogglePause={() => {
                vibrate('tap');
                speech.togglePause();
              }}
              onStop={() => {
                vibrate('tap');
                speech.stop();
              }}
              onChangeRate={(val) => updateSetting('speechRate', val)}
              onChangeVolume={(val) => updateSetting('speechVolume', val)}
            />

            <DetectionPanel
              liveAnnouncement={liveAnnouncement}
              lastMode={lastMode}
              lastTimestamp={lastTimestamp}
              objects={objects}
              ocrResult={ocrResult}
              sceneDescription={sceneDescription}
              apiError={apiError}
              totalMs={totalMs}
              isScanning={isScanning}
              scanCount={scanCount}
              activeModel={activeModel}
              openVocabulary={openVocabulary}
              precision={settings.precision}
              onSpeakText={(txt) => publishAnnouncement(txt, { speakNow: true })}
            />
          </div>
        </div>

        <SafetyNotice />
      </main>

      <SettingsPanel
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSetting={updateSetting}
        onResetSettings={resetSettings}
        voices={speech.voices}
        hapticsSupported={hapticsSupported}
        vlmInfo={vlmInfo}
        onTestBackend={() => verifyBackendHealth({ announce: true })}
        backendStatus={backendStatus}
        activeModel={activeModel}
        openVocabulary={openVocabulary}
        onSaveCustomClasses={(classes) =>
          updateCustomClasses(classes, {
            baseUrlOverride: settingsRef.current.apiUrlOverride,
          })
        }
      />
    </div>
  );
}
