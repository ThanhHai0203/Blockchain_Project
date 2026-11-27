from pathlib import Path
import logging
import os
from flask import Flask, jsonify, request, send_from_directory
from backend.election_client import ElectionClient, ElectionError

ROOT = Path(__file__).resolve().parent.parent


def create_app(client=None, deployment_path=None):
    app = Flask(__name__, static_folder=None)
    path = Path(deployment_path or os.environ.get("ELECTION_DEPLOYMENT", ROOT / "deployments" / "local.json"))
    cached_client = client

    def get_client():
        nonlocal cached_client
        if cached_client is None:
            # Lazy loading lets the UI explain missing configuration and recover after deploy.
            cached_client = ElectionClient(path)
        return cached_client

    @app.after_request
    def no_cache(response):
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.errorhandler(ElectionError)
    def election_error(exc):
        app.logger.warning("%s: %s", exc.code, exc.message)
        return jsonify(error={"code": exc.code, "message": exc.message}), exc.status

    @app.get("/api/health")
    def health():
        return jsonify(get_client().health())

    @app.get("/api/deployment")
    def deployment():
        current = get_client()
        current.health()
        return jsonify(current.deployment)

    @app.get("/api/results")
    def results():
        return jsonify(get_client().results(request.args.get("voter")))

    @app.get("/")
    def index():
        if not (ROOT / "dist" / "index.html").is_file():
            return "Chưa build giao diện. Chạy npm run build:web hoặc mở Vite ở http://127.0.0.1:5173.", 503
        return send_from_directory(ROOT / "dist", "index.html")

    @app.get("/assets/<path:filename>")
    def assets(filename):
        return send_from_directory(ROOT / "dist" / "assets", filename)

    return app


logging.basicConfig(level=logging.INFO)
app = create_app()
