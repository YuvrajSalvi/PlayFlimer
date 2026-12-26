#!/bin/sh
# Start PlayFlimer (web UI + MovieBox API proxy on port 8080)
cd "$(dirname "$0")" || exit 1
exec python3 app.py --host "${PLAYFLIMER_HOST:-127.0.0.1}" --port "${PLAYFLIMER_PORT:-8080}"
