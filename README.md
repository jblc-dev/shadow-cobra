# shadow-cobra

Music app for actually discovering new music - not an echo chamber.

## Layout

```
src/backend/         Python application package (importable as `backend`)
  cli.py             command-line entry point
  db/                spotify CSV loading + filtering state
  filters/           track filtering rules
  graph/             Musicmap genre graph
  playback/          yt-dlp / mpv streaming
  web/server.py      local HTTP API + static host for the web app
src/web/cobra/       Solid 2 + Tailwind web app
tools/               offline scripts that generate data/ (not importable by the app)
data/                graph JSON + spotify_data.csv (gitignored)
```

## Running

```sh
pip install -e .
cobra            # CLI
cobra-gui        # local web app (API + built frontend on :8777)
```

Without installing:

```sh
PYTHONPATH=src .venv/bin/python -m backend.cli
PYTHONPATH=src .venv/bin/python -m backend.web.server
```

### Web app development

The backend serves the API on `http://127.0.0.1:8777`. In a second terminal,
run Vite with hot reload; it proxies `/api` to the backend:

```sh
# terminal 1
PYTHONPATH=src .venv/bin/python -m backend.web.server --no-browser

# terminal 2
cd src/web/cobra
npm install
npm run dev        # http://localhost:3000
```

To serve the app from the Python server instead:

```sh
cd src/web/cobra
npm run build      # writes dist/client
cd ../../..
PYTHONPATH=src .venv/bin/python -m backend.web.server
```

The first discovery request loads `data/spotify_data.csv` (about 1.1M rows),
so it takes a few seconds; later requests use the loaded database.

## API

| Method | Path            | Purpose                                      |
| ------ | --------------- | -------------------------------------------- |
| GET    | `/api/health`   | backend / mpv / frontend-build status        |
| GET    | `/api/status`   | playback state, current item, queue length   |
| GET    | `/api/genres`   | Musicmap genres grouped by supergenre        |
| POST   | `/api/filter`   | apply genre + range filters, return a count  |
| POST   | `/api/random`   | pick a random track from the current filter  |
| POST   | `/api/queue`    | queue a track id or a free-text search       |
| POST   | `/api/play`     | start/resume playback, optionally with a track |
| POST   | `/api/pause`    | pause playback                               |
| POST   | `/api/resume`   | resume playback                              |
| POST   | `/api/skip`     | skip to the next queued track                |
| POST   | `/api/stop`     | stop playback and clear the queue            |
| POST   | `/api/volume`   | set volume (`{"level": 0-100}`)              |

Playback happens on the machine running the backend: yt-dlp resolves the
search and mpv plays the stream, so mpv must be on `PATH`.

## Data

`data/musicmap-graph.json` and `data/musicmap-graph-cleaned.json` are tracked.
`data/spotify_data.csv` is not, and must be supplied locally.

Regenerate the graph artifacts with:

```sh
python3 tools/fetch_musicmap_graph.py --out-dir data
python3 tools/build_cleaned_graph.py
```
