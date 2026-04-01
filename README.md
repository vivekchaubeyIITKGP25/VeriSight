# VeriSight

I built VeriSight as a media authenticity checker that feels like a real product instead of a rough prototype.

This repo includes:

- a web app for image uploads, video-link checks, and forwarded-message review
- a Chrome extension with right-click analysis and a quick overlay
- a FastAPI backend for heavier processing and optional server-side reasoning
- product and design documents for a larger rollout

## What VeriSight does

I use VeriSight to inspect:

- manipulated or recompressed images
- suspicious video links and repost chains
- synthetic-looking media cues
- forwarded messages and risky captions
- explainable evidence, confidence, and next-step guidance

## Project structure

- [index.html](/home/max/project/truthlens/index.html)
- [css/style.css](/home/max/project/truthlens/css/style.css)
- [js/app.js](/home/max/project/truthlens/js/app.js)
- [backend/server.py](/home/max/project/truthlens/backend/server.py)
- [backend/requirements.txt](/home/max/project/truthlens/backend/requirements.txt)
- [manifest.json](/home/max/project/truthlens/manifest.json)
- [extension/popup.html](/home/max/project/truthlens/extension/popup.html)
- [design.md](/home/max/project/truthlens/design.md)
- [docs/system-blueprint.md](/home/max/project/truthlens/docs/system-blueprint.md)

## Requirements

I recommend:

- `python3` 3.10 or newer
- `python3-venv`
- Chrome or Brave for the extension

If `python3 -m venv` is missing, I install it with:

```bash
sudo apt install python3-venv
```

## Run options

I can run this project in two ways:

1. frontend only
2. full app with backend

The frontend-only mode is the fastest way to demo the UI. The full app is the recommended way to run the project because it gives me backend-backed analysis and optional server-side reasoning.

## Option 1: Run the frontend only

From the project root:

```bash
cd /home/max/project/truthlens
python3 -m http.server 8080
```

Then I open:

```text
http://127.0.0.1:8080
```

What I get in this mode:

- the full web interface
- local browser-side checks
- upload, link, and message review
- no backend dependency

What I do not get in this mode:

- backend API responses
- server-side reasoning

## Option 2: Run the full app with backend

This is the setup I recommend for normal use.

### Step 1: Go to the project folder

```bash
cd /home/max/project/truthlens
```

### Step 2: Create a virtual environment

```bash
python3 -m venv .venv
```

### Step 3: Activate it

```bash
source .venv/bin/activate
```

Every time I open a new terminal, I run this again:

```bash
source .venv/bin/activate
```

### Step 4: Install backend dependencies

```bash
python -m pip install --upgrade pip
python -m pip install -r backend/requirements.txt
```

### Step 5: Create the backend env file

```bash
cp backend/.env.example backend/.env
```

The example file is here:

- [backend/.env.example](/home/max/project/truthlens/backend/.env.example)

### Step 6: Edit `backend/.env`

Minimum example:

```env
REASONING_API_KEY=
REASONING_MODEL=gpt-4.1-mini
ALLOWED_ORIGINS=*
```

Notes:

- If `REASONING_API_KEY` is empty, the backend still runs
- If I add a valid key, VeriSight can use server-side reasoning
- `ALLOWED_ORIGINS=*` is fine for local development

### Step 7: Start the backend

```bash
uvicorn backend.server:app --reload
```

### Step 8: Open the app

```text
http://127.0.0.1:8000
```

In this mode, the backend serves the frontend too, so I do not need a separate static server.

## How I know it is working

When the backend is running:

- the page opens at `http://127.0.0.1:8000`
- the runtime badge should show backend availability
- the `Backend Settings` dialog can point to `http://127.0.0.1:8000`

Useful API endpoints:

- `GET /api/health`
- `GET /api/status`
- `POST /api/analyze/text`
- `POST /api/analyze/url`
- `POST /api/analyze/image`

Example:

```text
http://127.0.0.1:8000/api/status
```

## Chrome extension

The extension files are:

- [manifest.json](/home/max/project/truthlens/manifest.json)
- [background.js](/home/max/project/truthlens/background.js)
- [content.js](/home/max/project/truthlens/content.js)
- [extension/popup.html](/home/max/project/truthlens/extension/popup.html)

### How I load the extension

1. Open `chrome://extensions`
2. Turn on `Developer mode`
3. Click `Load unpacked`
4. Select `/home/max/project/truthlens`

### How I use it

- click the VeriSight extension icon
- analyze the current page from the popup
- right-click an image, video, or link and choose `Analyze Media with VeriSight`

### Important note about the extension

The extension opens the packaged VeriSight console from the extension bundle. That means:

- it works in local mode even without the backend
- if I want backend-backed analysis inside the extension console, I open `Backend Settings` and set:

```text
http://127.0.0.1:8000
```

After editing extension files, I reload the extension on `chrome://extensions`.

## Local workflow I recommend

For the cleanest demo flow, I do this:

1. Start the backend with `uvicorn backend.server:app --reload`
2. Open `http://127.0.0.1:8000`
3. Load the Chrome extension
4. In the extension console, set backend URL to `http://127.0.0.1:8000`

That gives me:

- the web app
- the extension
- backend-backed analysis
- optional server-side reasoning if a key is configured

## Troubleshooting

### `externally-managed-environment`

If `pip install` fails with `externally-managed-environment`, I use the virtual environment flow above instead of system Python.

### `ModuleNotFoundError: No module named 'fastapi'`

This means the virtual environment is not active or dependencies are not installed yet.

I fix it with:

```bash
cd /home/max/project/truthlens
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
```

### The extension does not show my latest changes

I open `chrome://extensions` and press `Reload` on the VeriSight extension.

### The app opens but backend features are unavailable

I check:

- is `uvicorn` still running
- is the app opened at `http://127.0.0.1:8000`
- is the backend URL in settings exactly `http://127.0.0.1:8000`

### I only want to test the UI quickly

I use:

```bash
python3 -m http.server 8080
```

and open:

```text
http://127.0.0.1:8080
```

## Product notes

- I treat every result as a signal, not absolute truth
- I optimized the product for clarity, explainability, and usability
- heavy production inference still belongs in backend services, not only in the browser

## Additional docs

- [design.md](/home/max/project/truthlens/design.md)
- [docs/system-blueprint.md](/home/max/project/truthlens/docs/system-blueprint.md)
- [backend/schema.sql](/home/max/project/truthlens/backend/schema.sql)
