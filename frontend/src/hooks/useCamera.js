import { useCallback, useEffect, useRef, useState } from 'react';

function friendlyCameraError(err) {
  if (!err) return 'Unable to access the camera.';
  const name = err.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Please allow camera access in your browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device. You can still upload an image to analyze.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera appears to be in use by another app. Close other video apps and try again.';
  }
  if (name === 'OverconstrainedError') {
    return 'The requested camera mode is unavailable on this device. Switching to default camera.';
  }
  return err.message || 'Unable to access the camera.';
}

export function useCamera() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [isActive, setIsActive] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [error, setError] = useState(null);
  const [videoSize, setVideoSize] = useState({ width: 0, height: 0 });

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // Ignore enumeration errors
    }
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsActive(false);
    setVideoSize({ width: 0, height: 0 });
  }, []);

  const startCamera = useCallback(
    async ({ mode = facingMode, deviceId = selectedDeviceId } = {}) => {
      setError(null);

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        const msg =
          'Camera access requires a secure HTTPS connection (or localhost). Open VisionMate over HTTPS on your phone.';
        setError(msg);
        return { ok: false, error: msg };
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        const msg =
          'This browser does not support camera access. Use a modern browser or upload an image instead.';
        setError(msg);
        return { ok: false, error: msg };
      }

      setIsStarting(true);
      stopCamera();

      const buildConstraints = (useDevice, useFacing) => {
        const video = {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        };
        if (useDevice) {
          video.deviceId = { exact: useDevice };
        } else if (useFacing) {
          video.facingMode = { ideal: useFacing };
        }
        return { video, audio: false };
      };

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(
            buildConstraints(deviceId, deviceId ? null : mode)
          );
        } catch (firstErr) {
          if (
            firstErr.name === 'OverconstrainedError' ||
            firstErr.name === 'NotFoundError'
          ) {
            // Fallback gracefully for laptop webcams or single-camera devices
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw firstErr;
          }
        }

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
          const handleMeta = () => {
            setVideoSize({
              width: videoEl.videoWidth || 0,
              height: videoEl.videoHeight || 0,
            });
          };
          videoEl.onloadedmetadata = handleMeta;
          if (videoEl.videoWidth > 0) handleMeta();
        }

        setFacingMode(mode);
        if (deviceId) setSelectedDeviceId(deviceId);
        setIsActive(true);
        setIsStarting(false);
        refreshDevices();
        return { ok: true };
      } catch (err) {
        const msg = friendlyCameraError(err);
        setError(msg);
        setIsStarting(false);
        setIsActive(false);
        return { ok: false, error: msg };
      }
    },
    [facingMode, selectedDeviceId, stopCamera, refreshDevices]
  );

  const switchCamera = useCallback(async () => {
    if (devices.length > 1 && selectedDeviceId) {
      const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
      const next = devices[(idx + 1) % devices.length];
      if (isActive) {
        return startCamera({ deviceId: next.deviceId });
      }
      setSelectedDeviceId(next.deviceId);
      return { ok: true, label: next.label || 'next camera' };
    }

    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setSelectedDeviceId('');
    if (isActive) {
      const res = await startCamera({ mode: nextMode, deviceId: '' });
      return { ...res, facingMode: nextMode };
    }
    setFacingMode(nextMode);
    return { ok: true, facingMode: nextMode };
  }, [devices, selectedDeviceId, facingMode, isActive, startCamera]);

  const captureFrame = useCallback((maxWidth = 800, quality = 0.78) => {
    const videoEl = videoRef.current;
    if (!videoEl || !streamRef.current || videoEl.readyState < 2 || !videoEl.videoWidth) {
      return Promise.resolve(null);
    }

    const srcW = videoEl.videoWidth;
    const srcH = videoEl.videoHeight;
    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.resolve(null);

    ctx.drawImage(videoEl, 0, 0, dstW, dstH);

    return new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          resolve(blob || null);
        },
        'image/jpeg',
        quality
      );
    });
  }, []);

  useEffect(() => {
    refreshDevices();
    return () => {
      stopCamera();
    };
  }, [refreshDevices, stopCamera]);

  return {
    videoRef,
    isActive,
    isStarting,
    facingMode,
    devices,
    selectedDeviceId,
    videoSize,
    error,
    setError,
    startCamera,
    stopCamera,
    switchCamera,
    setSelectedDeviceId,
    captureFrame,
  };
}
