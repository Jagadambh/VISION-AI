# Build the existing React frontend; no API keys or backend URLs in this bundle.
FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src ./src
COPY frontend/public ./public
ENV VITE_API_URL=/api
RUN npm run build

# Production CPU inference service.
FROM python:3.11-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    PORT=8080 OCR_USE_GPU=false YOLO_MODEL=yolov8s-worldv2.pt \
    OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 CORS_ORIGINS=""
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt gunicorn \
 && pip install --no-cache-dir 'git+https://github.com/ultralytics/CLIP.git'
RUN useradd --create-home --uid 10001 vision && chown vision:vision /app
COPY --chown=vision:vision backend/*.py ./
COPY --chown=vision:vision serve.py ./
COPY --from=frontend --chown=vision:vision /build/dist /app/dist
USER vision
# Download/cache the model weights in the build rather than on every cold start.
RUN python -c "from detection import load_model; from ocr import load_reader; load_model(); load_reader()"
EXPOSE 8080
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-8080} --workers 1 --threads 2 --timeout 180 --access-logfile - serve:application"]
