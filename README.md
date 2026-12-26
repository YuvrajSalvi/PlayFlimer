# PlayFlimer

A streaming web app (PWA-style) built on top of the bundled **MovieBox REST API** (`backend/`), with a **fully configurable package / app name**.

> ⚠️ The upstream MovieBox API source included here notes that MovieBox may block the bypass, so stream extraction can fail or be rate-limited even when the app itself is working correctly.

## Run

```sh
cd PlayFlimer
python3 app.py                 # UI + proxy at http://127.0.0.1:8080
```

The optional bundled upstream backend can be started separately if its Python dependencies are installed:

```sh
pip install -r backend/requirements.txt
cd backend && uvicorn api:app --host 127.0.0.1 --port 8000
```

If you already have a reachable MovieBox API deployment, set `apiBase` to its URL in **Settings** (or `config.json`) instead.

## Use any package name

The package name is never hardcoded in the UI. Change it in any of these ways:

1. **Settings in the app** — edit *Package name / app ID* and press Save (updates `config.json`, page title, footer, generated `manifest.json` `id`, and npm `package.json` when hosted by `app.py`).
2. **One command** — `node scripts/set-package-name.mjs com.example.myplayer "My Player"`
3. **Edit `config.json`** directly:
   ```json
   { "appName": "PlayFlimer", "packageName": "com.anything.you.want" }
   ```
4. **Environment variable** (overrides the file): `PLAYFLIMER_PACKAGE_NAME=com.anything.you.want python3 app.py`

Any non-empty string is accepted (e.g. `com.playflimer.app`, `org.example.movies`, `my-player`).

## Features

- Home / Movies / TV Series catalogs with paging, search + autocomplete suggestions
- Title details, genres, ratings, dubs, seasons and episode lists
- Stream resolution (MP4 / DASH) with quality picker, size/codec/source info, native video player and raw-stream external link
- Multi-language subtitle tracks (VTT/SRT when provided by the API)
- Local watchlist, responsive dark cinema UI, PWA manifest generated from the configured identity

## Files

- `config.json` — app name, package name, version, API base URL, colors
- `app.py` — stdlib-only server: static UI, `/api/config`, `/manifest.json`, `/api/moviebox/*` proxy
- `web/` — `index.html`, `styles.css`, `app.js`, `icon.svg`
- `backend/` — unmodified MovieBox REST API source from the attached archive
- `scripts/set-package-name.mjs` — updates `config.json` and `package.json` together
