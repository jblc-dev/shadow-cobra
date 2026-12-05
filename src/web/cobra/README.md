# Cobra web app

Solid 2 + Tailwind frontend for the Cobra music player. It talks to the
Python backend at `/api` (see the repository README for endpoints).

## Development

Start the backend from the repository root:

```sh
PYTHONPATH=src .venv/bin/python -m backend.web.server --no-browser
```

Then, in this directory:

```sh
npm install
npm run dev        # http://localhost:3000, proxies /api -> :8777
```

## Build

```sh
npm run build      # writes dist/client
```

The Python server (`cobra-gui`) serves `dist/client` when it exists.

## Checks

```sh
npm run lint
npm test
```
