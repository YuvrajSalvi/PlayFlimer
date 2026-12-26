# Permanent Base URL (Deploy MovieBox API)

PlayFlimer needs a **MovieBox API base URL**. For a *permanent* URL, deploy the `backend/` folder to a hosting service (free tier is enough). After deploy you will get a URL like:

- `https://your-app.vercel.app`
- `https://your-app.up.railway.app`
- `https://your-app.onrender.com`

Put that URL in PlayFlimer **Settings → MovieBox API base URL** (or in `config.json` as `apiBase`).

## Option A — Vercel (easy, permanent HTTPS URL)

1. Make a GitHub account (if you don't have one).
2. Create a new GitHub repo and upload the contents of the `backend/` folder (these files must be at the repo root: `api.py`, `main.py`, `requirements.txt`, `vercel.json`).
3. Go to https://vercel.com, sign in with GitHub, click **Add New → Project**, import that repo.
4. Deploy (default settings are fine). Vercel will give you a permanent URL.
5. Test it: open `https://YOUR-URL/search?q=avatar`
6. Paste `https://YOUR-URL` into PlayFlimer Settings.

## Option B — Railway

1. Push the `backend/` folder to a GitHub repo (same as above).
2. Go to https://railway.app, **New Project → Deploy from GitHub repo**.
3. Railway reads `railway.json` / `Procfile` and starts: `uvicorn main:app --host 0.0.0.0 --port $PORT`
4. Copy the generated public domain and use it as the base URL.

## Option C — Render

1. Push `backend/` to GitHub.
2. On https://render.com create a **New Web Service** from the repo.
3. Build command: `pip install -r requirements.txt`
4. Start command: `uvicorn main:app --host 0.0.0.0 --port $PORT`
5. Use the Render URL as the base URL.

## Option D — Local "permanent on this phone" (not public)

This gives a stable local URL (`http://127.0.0.1:8000`) but only works while the server is running on this device.

```sh
cd /data/user/0/ai.antigem/files/home/projects/PlayFlimer
pip install -r backend/requirements.txt
cd backend && python3 -m uvicorn api:app --host 127.0.0.1 --port 8000
```

Then run PlayFlimer (`python3 app.py`) and keep base URL as `http://127.0.0.1:8000`.

## Important

- The upstream MovieBox source may be blocked/rate-limited at times; that is an upstream issue, not a PlayFlimer UI issue.
- Never publish secrets. This backend has no API key; your deployed URL is the only value you need.
- If you deploy, use **your own** hosting account and URL (that is your permanent base URL).
