from pathlib import Path
import logging
import os
from flask import Flask, jsonify, request, send_from_directory
from Backend.election_client import ElectionClient, ElectionError

ROOT = Path(__file__).resolve().parent.parent


def create_app(client=None, deployment_path=None):
    app = Flask(__name__, static_folder=None)
    path = Path(deployment_path or os.environ.get("ELECTION_DEPLOYMENT", ROOT / "deployments" / "local.json"))
    cached_client = client
    cached_stamp = None

    def get_client():
        nonlocal cached_client, cached_stamp
        if client is not None:
            return cached_client
        try:
            stat = path.stat()
            stamp = (stat.st_mtime_ns, stat.st_size)
        except OSError:
            cached_client = None
            cached_stamp = None
            # Let ElectionClient raise the standard DEPLOYMENT_UNAVAILABLE error.
            return ElectionClient(path)
        if cached_client is None or stamp != cached_stamp:
            cached_client = ElectionClient(path)
            cached_stamp = stamp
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

    @app.get("/api/activity")
    def activity():
        return jsonify(get_client().activity())

    def serve_page(filename):
        if not (ROOT / "dist" / filename).is_file():
            return f"Frontend build not found. Run npm run build:web or open Vite at http://127.0.0.1:5173/{filename}.", 503
        return send_from_directory(ROOT / "dist", filename)

    @app.get("/")
    def index():
        return serve_page("ui1.html")

    @app.get("/ui1.html")
    def voter_page():
        return serve_page("ui1.html")

    @app.get("/ui2.html")
    def admin_page():
        return serve_page("ui2.html")

    @app.get("/assets/<path:filename>")
    def assets(filename):
        return send_from_directory(ROOT / "dist" / "assets", filename)

    return app


logging.basicConfig(level=logging.INFO)
app = create_app()
