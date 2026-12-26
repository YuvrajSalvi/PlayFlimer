#!/usr/bin/env python3
"""PlayFlimer host server: static web app + MovieBox API proxy.

Usage:
    python3 app.py [--host 127.0.0.1] [--port 8080]

Configuration lives in config.json (or environment variables):
    PLAYFLIMER_PACKAGE_NAME   overrides config.json packageName
    PLAYFLIMER_APP_NAME       overrides config.json appName
    PLAYFLIMER_API_BASE       overrides config.json apiBase
"""

import argparse
import json
import os
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse, urlunparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
CONFIG_FILE = ROOT / "config.json"

DEFAULT_CONFIG = {
    "appName": "PlayFlimer",
    "packageName": "com.playflimer.app",
    "version": "1.0.0",
    "apiBase": "",
    "themeColor": "#0b0f1a",
    "accentColor": "#e50914",
}

MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".webmanifest": "application/manifest+json",
}


def load_config():
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_FILE.exists():
        try:
            cfg.update(json.loads(CONFIG_FILE.read_text(encoding="utf-8")))
        except (OSError, ValueError) as exc:
            print(f"Warning: could not read {CONFIG_FILE}: {exc}", file=sys.stderr)
    for key, env in (
        ("packageName", "PLAYFLIMER_PACKAGE_NAME"),
        ("appName", "PLAYFLIMER_APP_NAME"),
        ("apiBase", "PLAYFLIMER_API_BASE"),
    ):
        if os.environ.get(env):
            cfg[key] = os.environ[env].strip()
    return cfg


CONFIG = load_config()


def public_config():
    return {
        "appName": str(CONFIG.get("appName") or "PlayFlimer"),
        "packageName": str(CONFIG.get("packageName") or "com.playflimer.app"),
        "version": str(CONFIG.get("version") or "1.0.0"),
        "apiBase": str(CONFIG.get("apiBase") or ""),
        "themeColor": str(CONFIG.get("themeColor") or "#0b0f1a"),
        "accentColor": str(CONFIG.get("accentColor") or "#e50914"),
    }


def save_config(data):
    global CONFIG
    for key in ("appName", "packageName", "version", "apiBase", "themeColor", "accentColor"):
        if key in data:
            CONFIG[key] = str(data[key]).strip()
    if not CONFIG["packageName"]:
        CONFIG["packageName"] = DEFAULT_CONFIG["packageName"]
    if not CONFIG["appName"]:
        CONFIG["appName"] = DEFAULT_CONFIG["appName"]
    CONFIG_FILE.write_text(json.dumps(public_config(), indent=2) + "\n", encoding="utf-8")
    return public_config()


def api_target():
    base = str(CONFIG.get("apiBase") or "http://127.0.0.1:8000").rstrip("/")
    return base


class Handler(BaseHTTPRequestHandler):
    server_version = "PlayFlimer/1.0"

    def _send(self, status, payload, content_type="application/json; charset=utf-8", extra=None):
        raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path == "/api/config":
            return self._send(200, public_config())
        if path == "/api/health":
            return self._send(200, {"ok": True, "app": public_config()})
        if path == "/manifest.json":
            cfg = public_config()
            return self._send(200, {
                "name": cfg["appName"],
                "short_name": cfg["appName"],
                "id": cfg["packageName"],
                "description": f"{cfg['appName']} — stream movies and series via MovieBox API",
                "start_url": "/",
                "display": "standalone",
                "background_color": cfg["themeColor"],
                "theme_color": cfg["themeColor"],
                "icons": [{"src": "/icon.svg", "sizes": "any", "type": "image/svg+xml"}],
            })
        if path.startswith("/api/moviebox/"):
            return self._proxy(parsed, "/api/moviebox/")
        return self._static(path)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/config":
            length = int(self.headers.get("Content-Length") or 0)
            try:
                data = json.loads(self.rfile.read(length) or b"{}")
                if not isinstance(data, dict):
                    raise ValueError("expected JSON object")
                return self._send(200, save_config(data))
            except (ValueError, UnicodeDecodeError) as exc:
                return self._send(400, {"error": f"Invalid config: {exc}"})
        if parsed.path.startswith("/api/moviebox/"):
            return self._proxy(parsed, "/api/moviebox/")
        return self._send(404, {"error": "Not found"})

    def _static(self, path):
        if path == "/":
            path = "/index.html"
        target = (WEB / path.lstrip("/")).resolve()
        if not str(target).startswith(str(WEB.resolve())) or not target.is_file():
            return self._send(404, {"error": "Not found"})
        raw = target.read_bytes()
        return self._send(200, raw, MIME.get(target.suffix, "application/octet-stream"))

    def _proxy(self, parsed, prefix):
        upstream_path = parsed.path[len(prefix):]
        if not upstream_path.startswith("/"):
            upstream_path = "/" + upstream_path
        query = parsed.query
        # Optional per-request API base override from the client settings.
        override = self.headers.get("X-PlayFlimer-Api-Base")
        base = (override or api_target()).rstrip("/")
        url = urlunparse((urlparse(base).scheme, urlparse(base).netloc, upstream_path, "", query, ""))
        method = "POST" if self.command == "POST" else "GET"
        body = None
        if method == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length) if length else None
        req = Request(url, data=body, method=method)
        req.add_header("Accept", "application/json")
        req.add_header("User-Agent", "PlayFlimer/1.0")
        if body:
            req.add_header("Content-Type", "application/json")
        try:
            with urlopen(req, timeout=25) as resp:
                raw = resp.read()
                ctype = resp.headers.get("Content-Type", "application/json")
                return self._send(resp.status, raw, ctype)
        except HTTPError as exc:
            raw = exc.read()
            try:
                payload = json.loads(raw.decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                payload = {"error": f"Upstream HTTP {exc.code}", "detail": raw.decode("utf-8", "replace")[:500]}
            return self._send(exc.code, payload)
        except (URLError, TimeoutError, OSError) as exc:
            return self._send(502, {
                "error": "Could not reach the MovieBox API backend",
                "detail": str(exc),
                "hint": "Start backend/api.py (uvicorn api:app --port 8000) or set apiBase in Settings / config.json",
                "apiBase": base,
            })


def main():
    parser = argparse.ArgumentParser(description="PlayFlimer web app + MovieBox API proxy")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    cfg = public_config()
    print(f"{cfg['appName']} ({cfg['packageName']}) running at http://{args.host}:{args.port}")
    print(f"Upstream MovieBox API: {cfg['apiBase'] or 'http://127.0.0.1:8000'}")
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
