"""Same-origin production hosting for VisionMate's unchanged Flask API."""
import os
from pathlib import Path
from flask import request, jsonify, send_from_directory

# API keys are never required for the public demonstration.
# If operators deliberately enable a paid external VLM, configure its key only
# in the hosting service's secret store.
os.environ.setdefault("CORS_ORIGINS", "")

from app import app

DIST = Path(__file__).resolve().parent / "dist"


@app.before_request
def protect_shared_model():
    # The single backend's class vocabulary is shared by every visitor.
    # Do not let an unauthenticated visitor change what others detect.
    if request.path == "/classes" and request.method == "POST":
        return jsonify(ok=False, error="Custom class updates are disabled on the shared public demo."), 403


@app.get("/")
def index():
    return send_from_directory(DIST, "index.html", max_age=0)


@app.get("/<path:filename>")
def static_asset(filename):
    return send_from_directory(DIST, filename, max_age=0 if filename in {"index.html", "sw.js", "manifest.json"} else None)


class PrefixMiddleware:
    """Map frontend /api requests to the original Flask routes."""
    def __init__(self, flask_app):
        self.flask_app = flask_app

    def __call__(self, environ, start_response):
        path = environ.get("PATH_INFO", "")
        if path.startswith("/api/"):
            environ["PATH_INFO"] = path[4:]
        return self.flask_app(environ, start_response)


application = PrefixMiddleware(app)
