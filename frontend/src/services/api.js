/**
 * VisionMate API Service
 *
 * Uses environment variable VITE_API_URL (or user-saved override in Settings)
 * so production deployments never hardcode localhost URLs.
 * During local development (`npm run dev`), falls back to Vite's `/api` proxy.
 */

const STORAGE_KEY_API_URL = 'visionmate_api_url';

export function getSavedApiUrl() {
  try {
    return (localStorage.getItem(STORAGE_KEY_API_URL) || '').trim();
  } catch {
    return '';
  }
}

export function setSavedApiUrl(url) {
  try {
    const cleaned = (url || '').trim().replace(/\/+$/, '');
    if (cleaned) {
      localStorage.setItem(STORAGE_KEY_API_URL, cleaned);
    } else {
      localStorage.removeItem(STORAGE_KEY_API_URL);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getApiBaseUrl(overrideUrl = '') {
  const custom = (overrideUrl || getSavedApiUrl() || '').trim().replace(/\/+$/, '');
  if (custom) return custom;

  const envUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;

  if (import.meta.env.DEV) {
    return '/api';
  }

  return '';
}

function buildErrorMessage(error, url) {
  if (error?.name === 'AbortError') {
    return 'Request cancelled or timed out.';
  }
  if (error instanceof TypeError) {
    return `Unable to reach the VisionMate backend at ${url || 'this origin'}. Make sure the Flask server is running and accessible over HTTPS/CORS.`;
  }
  return error?.message || 'An unexpected error occurred while contacting the backend.';
}

async function fetchJson(path, options = {}, { timeoutMs = 45000, baseUrlOverride = '' } = {}) {
  const baseUrl = getApiBaseUrl(baseUrlOverride);
  const fullUrl = `${baseUrl}${path}`;

  const controller = new AbortController();
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(fullUrl, {
      ...options,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await response.json() : null;

    if (!response.ok) {
      let serverMsg = data?.error || data?.message;
      if (!serverMsg) {
        if (!isJson && response.status >= 500 && baseUrl === '/api') {
          serverMsg =
            'VisionMate backend is offline or unreachable on port 5000. Please start the Flask server (python app.py) and try again.';
        } else {
          serverMsg = `Server returned HTTP ${response.status}.`;
        }
      }
      const err = new Error(serverMsg);
      err.status = !isJson && response.status >= 500 && baseUrl === '/api' ? undefined : response.status;
      err.payload = data;
      throw err;
    }

    if (!isJson) {
      throw new Error('Unexpected non-JSON response from backend. Verify the API URL.');
    }

    return data;
  } catch (error) {
    const wrapped = new Error(buildErrorMessage(error, baseUrl));
    wrapped.name = error?.name || 'Error';
    wrapped.status = error?.status;
    wrapped.isAbort = error?.name === 'AbortError';
    throw wrapped;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function buildImageFormData(blobOrFile, params = {}) {
  const formData = new FormData();
  const filename = blobOrFile?.name || 'frame.jpg';
  formData.append('image', blobOrFile, filename);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      formData.append(key, String(value));
    }
  });

  return formData;
}

export async function checkHealth({ signal, baseUrlOverride = '' } = {}) {
  return fetchJson('/health', { method: 'GET', signal }, { timeoutMs: 8000, baseUrlOverride });
}

export async function getActiveClasses({ signal, baseUrlOverride = '' } = {}) {
  return fetchJson('/classes', { method: 'GET', signal }, { timeoutMs: 10000, baseUrlOverride });
}

export async function updateCustomClasses(classes, { signal, baseUrlOverride = '' } = {}) {
  return fetchJson(
    '/classes',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classes }),
      signal,
    },
    { timeoutMs: 60000, baseUrlOverride }
  );
}

export async function detectObjects(
  blobOrFile,
  { confidence = 0.3, maxDetections = 20, precision = 'balanced', signal, baseUrlOverride = '' } = {}
) {
  const body = buildImageFormData(blobOrFile, {
    confidence,
    max_detections: maxDetections,
    precision,
  });
  return fetchJson('/detect', { method: 'POST', body, signal }, { timeoutMs: 60000, baseUrlOverride });
}

export async function readText(
  blobOrFile,
  { ocrConfidence = 0.3, signal, baseUrlOverride = '' } = {}
) {
  const body = buildImageFormData(blobOrFile, {
    ocr_confidence: ocrConfidence,
  });
  return fetchJson('/read-text', { method: 'POST', body, signal }, { timeoutMs: 90000, baseUrlOverride });
}

export async function analyzeImage(
  blobOrFile,
  {
    confidence = 0.3,
    ocrConfidence = 0.3,
    precision = 'balanced',
    includeOcr = true,
    includeScene = true,
    useVlm = false,
    signal,
    baseUrlOverride = '',
  } = {}
) {
  const body = buildImageFormData(blobOrFile, {
    confidence,
    ocr_confidence: ocrConfidence,
    precision,
    include_ocr: includeOcr,
    include_scene: includeScene,
    use_vlm: useVlm,
  });
  return fetchJson('/analyze', { method: 'POST', body, signal }, { timeoutMs: 120000, baseUrlOverride });
}
