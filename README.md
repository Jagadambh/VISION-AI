# VisionMate — AI-Powered Visual Impairment Assistive System

**VisionMate** is a responsive, installable Progressive Web App (PWA) backed by a Python Flask computer vision API. It helps blind and low-vision users understand their surroundings through spoken descriptions of objects, scenes, and written text using an Android rear camera, laptop webcam, or uploaded images.

> **Important Safety Notice**
> VisionMate provides assistive audio hints only. Horizontal positions (**left**, **center**, **right**) reflect position inside the *camera frame*, **not physical distance**. VisionMate does **not** guarantee obstacle avoidance and is **not** a replacement for a white cane, guide dog, or orientation and mobility training.

---

## Features

- **Real-Time Object Detection (YOLO11n)** — Detects COCO classes (chairs, tables, people, bottles, phones, laptops, cars, doors/stops, etc.), reports horizontal frame position (*on your left*, *in front of you*, *on your right*), prevents repetitive announcements with configurable cooldowns, and supports adjustable confidence sensitivity.
- **OCR Text Reading (EasyOCR)** — Reads printed text from books, newspapers, signs, labels, documents, and screens. Includes **Read Text**, **Repeat Text**, **Pause/Resume Speech**, **Stop Speech**, and **Copy Text**.
- **AI Scene Description** — Separate mode combining detected objects and visible text into calm, natural spoken sentences. **Works completely offline / without any paid API key** using VisionMate's local rule-based scene generator. Optional Vision-Language Model (Gemini or OpenAI-compatible API) can be enabled via backend environment variables. Scene descriptions are clearly labeled as *inferred* separately from direct detections.
- **Voice Assistant** — Hands-free commands via Web Speech API (*"Start camera"*, *"Stop camera"*, *"Scan surroundings"*, *"Read text"*, *"Describe surroundings"*, *"What is in front of me?"*, *"Repeat"*, *"Stop speaking"*, *"Switch camera"*), with always-visible accessible command buttons when voice recognition is unavailable.
- **Image Upload Analysis** — Upload any image from a phone or laptop to run the YOLO + OCR + scene pipeline and automatically speak results.
- **Accessibility First** — Dark navy high-contrast UI, toggleable pure-black **High-Contrast Mode**, adjustable text size (`Normal`, `Large`, `Extra Large`), large thumb-friendly touch targets, full ARIA live regions and screen-reader labels, keyboard shortcuts (`S`, `R`, `D`, `Space`, `Esc`), voice confirmation of actions, mobile vibration feedback, and adjustable speech speed/volume/voice.
- **Cross-Device Installable PWA** — Rear camera (`facingMode: environment`) by default on phones, front/rear camera switching, webcam selector on laptops/desktops, PWA manifest + safe service worker (never caches live API calls), and zero hardcoded `localhost` URLs in production builds.

---

## Project Structure

```text
VisionMate/
├── backend/
│   ├── app.py              # Flask API server (/health, /detect, /read-text, /analyze)
│   ├── detection.py        # Ultralytics YOLO11n detector (load-once singleton)
│   ├── ocr.py              # EasyOCR reader with reading-order sorting
│   ├── scene.py            # Local rule-based & optional VLM scene descriptions
│   ├── requirements.txt    # Python dependencies
│   ├── test_api.py         # Automated API & helper tests
│   └── .env.example        # Backend configuration template
├── frontend/
│   ├── public/
│   │   ├── manifest.json   # PWA manifest
│   │   ├── sw.js           # Safe app-shell service worker
│   │   └── icons/          # SVG & PNG PWA icons (192, 512, maskable)
│   ├── src/
│   │   ├── components/     # Header, CameraView, ActionControls, DetectionPanel, etc.
│   │   ├── hooks/          # useCamera, useSpeech, useVoiceCommands, useHaptics, useSettings
│   │   ├── pages/          # Dashboard.jsx
│   │   ├── services/       # api.js, announcementManager.js
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js      # Dev proxy (/api -> http://localhost:5000)
│   └── .env.example        # Frontend API URL template
└── README.md
```

---

## Backend API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Health status, uptime, model load status (YOLO/EasyOCR), and whether an optional VLM key is configured. |
| `POST` | `/detect` | YOLO11n object detection only. Accepts `multipart/form-data` (`image` file) or JSON (`image` base64/data URL), plus optional `confidence` and `max_detections`. |
| `POST` | `/read-text` | EasyOCR text recognition only. Accepts `multipart/form-data` or JSON base64 `image`, plus optional `ocr_confidence`. |
| `POST` | `/analyze` | Full pipeline: YOLO detection + EasyOCR + inferred scene description. Supports optional `include_ocr`, `include_scene`, `use_vlm`, `confidence`, `ocr_confidence`. |

All errors return clean JSON `{ "ok": false, "error": "..." }` with proper HTTP status codes (`400`, `404`, `413`, `500`).

---

## Local Setup & Running

### Prerequisites
- **Python 3.10+** (tested with Python 3.11)
- **Node.js 18+ & npm** (required to run/build the React frontend)
- First time YOLO11n or EasyOCR runs, model weights (`yolo11n.pt` and EasyOCR English weights) are downloaded automatically once and cached locally.

### 1. Start the Flask Backend

**Windows (PowerShell):**
```powershell
cd VisionMate\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
python app.py
```

**macOS / Linux:**
```bash
cd VisionMate/backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python app.py
```

The API listens on `http://0.0.0.0:5000` by default. Verify with:
```bash
curl http://localhost:5000/health
```

### 2. Start the React Frontend

Open a second terminal:

```bash
cd VisionMate/frontend
npm install
npm run dev
```

Open `http://localhost:5173` on your laptop. During `npm run dev`, Vite automatically proxies `/api/*` requests to `http://localhost:5000`.

### 3. Production Build

```bash
cd VisionMate/frontend
cp .env.example .env
# Edit .env and set VITE_API_URL=https://your-backend-domain.com
npm run build
npm run preview
```

---

## Mobile Camera Access & HTTPS

Modern mobile browsers (Android Chrome, iOS Safari) **block `getUserMedia` camera access on plain `http://`** unless the origin is `localhost`. To use VisionMate on your phone:

1. **Recommended (Production / Sharing):** Deploy the frontend (`frontend/dist`) on an HTTPS host such as **Vercel**, **Netlify**, or **Cloudflare Pages** with `VITE_API_URL` pointing to your HTTPS Flask backend (e.g. Render, Railway, Fly.io, or a GPU/CPU VM behind Caddy/Nginx).
2. **Local Wi-Fi Testing:** Use a secure tunnel (such as `cloudflared tunnel` or `ngrok`) pointing to your Vite dev server (`5173`), OR pass `SSL_CERT` and `SSL_KEY` to `backend/.env`.
3. **Install as PWA:** Once opened over HTTPS on Android Chrome, tap the **Install** button in the header (or browser menu → *Add to Home screen*).

---

## Optional Vision-Language Model (VLM) Configuration

Basic object detection, OCR, and local natural scene descriptions work **without any API key**.

To enable enhanced AI scene descriptions when clicking **Describe Scene** (and toggling *Enhanced Vision AI Scene Mode* in Settings):

1. Open `backend/.env`.
2. Set **either**:
   - `GEMINI_API_KEY=your_key_here` (optional `GEMINI_MODEL=gemini-2.0-flash`)
   - **or** `OPENAI_API_KEY=your_key_here` (optional `OPENAI_MODEL=gpt-4o-mini`, `OPENAI_API_URL=...`)
3. Restart `python app.py`.

If the external API fails or is unreachable, VisionMate automatically falls back to its local rule-based scene description and notes the fallback in the UI.

---

## Running Backend Tests

```powershell
cd VisionMate\backend
.\.venv\Scripts\python.exe test_api.py
```

---

## Troubleshooting

- **"Backend Offline" badge in header:** Confirm `python app.py` is running on port `5000`, check `VITE_API_URL` (or custom API URL inside **Settings → Backend Connection**), and verify CORS origins in `backend/.env`.
- **Camera unavailable / permission denied:** Check browser site permissions for Camera, confirm you are on `https://` or `localhost`, and close other apps using the webcam. On laptops without a camera, use **Upload Image**.
- **Slow first detection / OCR call:** The first request downloads/loads `yolo11n.pt` and EasyOCR weights once into memory. Subsequent calls are much faster. Set `PRELOAD_MODELS=true` in `backend/.env` to load at server startup instead.
- **Voice commands not working:** Web Speech API recognition works best in Chrome/Edge on desktop and Android. On browsers without support (e.g., Firefox), use the visible command chips directly under the Voice Assistant panel.
- **Speech doesn't play on mobile:** Tap any button first (mobile browsers require a user gesture to unlock audio output) and check your device media volume and the VisionMate volume slider.
- **EasyOCR / PyTorch install issues on Windows:** Ensure you are using 64-bit Python 3.10 or 3.11. If `pip install` fails on `torch`, install CPU PyTorch first:
  ```powershell
  pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
  pip install -r requirements.txt
  ```
- **Node.js not recognized (`node` / `npm`):** Install Node.js LTS from https://nodejs.org/ or run `winget install OpenJS.NodeJS.LTS`, then restart your terminal.

---

## License & Responsible Use

Built as an educational and assistive accessibility project. Always pair VisionMate with established mobility tools and situational awareness.
