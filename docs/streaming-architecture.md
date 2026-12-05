# Cobra Streaming MVP — Architecture, Bufferspace, and API

Status: canonical context document for the streaming/queue work.
Last revised: 2026-12-05.

This file records the agreed MVP design, the decisions behind it, and the
vocabulary needed to continue the work later. If implementation diverges from
this document, update this document rather than leaving the divergence implicit.

---

## 1. Product context

Cobra is a music discovery app: a small Spotify-like service with a radio-like
"content engine" that proposes what should play next.

The core flow:

1. The browser plays audio.
2. The server owns the session and queue.
3. The content engine proposes tracks.
4. The server picks the best candidate for the radio flow.
5. The client buffers ahead so transitions feel instant.
6. The user can always override the queue.

The MVP deliverable is the **server-side API**. The Solid frontend is a
throwaway prototype and is not part of this scope.

---

## 2. Confirmed requirements

These are fixed for the MVP unless explicitly changed later.

### Playback

- Audio is decoded and played by the **browser**.
- The server does not use mpv and does not play audio locally.
- Media is **relayed through the server**; the browser does not fetch
  third-party URLs directly.
- The server does **not store full tracks**.
- The browser buffers full audio locally: **current track + up to 2 ahead**,
  with a configurable **10-minute total budget**.
- The server buffers only selection material: a **15-second tail of the
  current track** and **15-second windows of 4 candidate tracks**.
- Playback state must survive a browser refresh by resuming the same session,
  track, and position. The audio itself is re-fetched unless a persistent client
  cache is added later.
- After a server restart, a client with buffered audio may keep playing it, but
  the queue is gone because sessions are in memory.

### Sessions and queue

- Queues are **per session**.
- Multiple clients exist simultaneously; each client/session has its own queue.
- No authentication in the MVP.
- Sessions live in memory with an idle TTL (default 30 minutes).
- The server is the source of truth for queue order and playback state.
- Users can add, queue-next, play-now, remove, reorder, skip, advance, and
  replay.
- User items always have priority over auto items.
- User items are never evicted by the content engine.
- The auto region is kept filled up to a configurable maximum (default 10).
- Auto picks respect the session filter.

### Providers and matching

- Audio comes from a third-party provider: yt-dlp/YouTube now, Spotify or
  another provider later.
- The provider layer must be replaceable without changing the queue/session API.
- Matching mechanics are intentionally not finalized.
- The MVP provides the **framework**: candidate supply, 15-second audio windows,
  a scorer interface, and stable selection behavior.
- The default scorer uses metadata + filter/genre proximity. Audio embeddings
  (for example Essentia) can replace it later.

### Scope boundaries

In scope:

- Session lifecycle.
- Queue and playback APIs.
- Media relay.
- Server and client bufferspace contracts.
- Selection framework.
- Session cleanup.
- API tests later.

Out of scope:

- Frontend implementation.
- Auth/accounts.
- Persistent queues across server restarts.
- Full server-side audio storage.
- Transcoding, gapless playback, crossfade.
- Essentia/audio embeddings.
- Horizontal scaling.
- Search-result quality.
- Spotify integration.

---

## 3. Glossary

| Term | Meaning |
| --- | --- |
| **Session** | An isolated queue + playback state, identified by a generated ID. |
| **Item** | One slot in a queue. Has a server-generated `item_id`. Duplicate tracks are distinct items. |
| **TrackRef** | Provider-specific track identity plus optional display metadata. |
| **Provider** | The media source adapter (`yt` now, `spotify` later). |
| **Origin** | Whether an item was added by a `user` or by the content engine (`auto`). |
| **Bufferspace** | The bounded audio staging system used by both client and server. |
| **Tail** | The last ~15 seconds of the current track's relayed audio. |
| **Candidate window** | The first ~15 seconds of a candidate track. |
| **Buffer plan** | The server-published list of what the client should buffer, in priority order. |
| **Selection** | Scoring candidate windows against the current tail and ordering the auto region. |
| **Advance** | The client reporting that the current item ended; the server promotes the next item. |
| **Replay** | Restarting the current item at position 0. No previous-track stack in the MVP. |

---

## 4. System overview

```
Browser
  ├─ POST/GET queue + playback commands
  ├─ GET  /items/{item_id}/media      full audio relay, buffered locally
  └─ GET  /session                    snapshot + buffer plan (poll)
        │
        │  HTTP (localhost for now, no auth)
        ▼
FastAPI
  SessionManager
    └─ Session
         ├─ QueueState        revision, current, pending (user → auto)
         ├─ PlaybackState     status, position_ms
         ├─ ContentEngine     CandidateProvider fill + SelectionService
         └─ StreamHandler
              ├─ Media relay        provider → browser, no persistence
              ├─ ServerBufferspace  tail + 4 candidate windows
              └─ Worker pool        priority jobs, cancellation
```

The server is a **coordinator and relay**, not a media library. Its only audio
state is the two kinds of bounded windows in the bufferspace.

---

## 5. Bufferspace

Bufferspace is the central buffering abstraction. The client and server
implement the same contract with different capacities and span policies.

- The **client** buffers **full items** because it needs gapless playback.
- The **server** buffers **short analysis windows** because it only needs to
  compare the current tail with candidates.

They are not two unrelated caches. They share item identity, state transitions,
priority rules, invalidation rules, and the buffer plan.

### 5.1 Shared contract

A bufferspace is a bounded, item-keyed store of audio spans.

```text
key      = (item_id, span)
span     = FULL_ITEM | HEAD_15S | TAIL_15S | explicit (start_ms, end_ms)
state    = EMPTY | RESERVED | FETCHING | READY | FAILED | EVICTED
priority = PINNED | NEXT_1 | NEXT_2 | CANDIDATE | SPECULATIVE
```

Rules:

1. **Keyed by `item_id`, not `track_id`.** The same track can appear twice, and
   each queue slot has its own lifecycle.
2. **Every reservation has a reason and a priority.** The reason is visible in
   the buffer plan for debugging.
3. **Capacity is explicit.** Eviction is deterministic, not accidental.
4. **Pinned spans are never evicted.** On the client, the current item is
   pinned; on the server, the current tail is pinned.
5. **Readiness is monotonic until invalidation.** Once a span is `READY`, it
   stays readable until the item leaves the plan or the session ends.
6. **Invalidation follows queue revision.** If an item is removed, skipped, or
   replaced by `play_now`, its reservations are cancelled and its buffers are
   evicted.
7. **Cancellation is cooperative.** Aborted downloads stop reading, terminate
   the upstream request, and release their reservation.
8. **The server never stores a full item.** Server spans are always windows.
9. **The client never decides queue membership.** It buffers according to the
   server's plan.

Suggested interface (language-neutral):

```text
reserve(item_id, span, priority, reason) -> bool
append(item_id, span, bytes)
read(item_id, span) -> chunks
ready(item_id, span) -> bool
invalidate(item_id)
evict()
snapshot() -> BufferState
```

The server additionally computes the plan:

```text
plan(session, revision) -> {
  client: [BufferRequest, ...],
  server: [BufferRequest, ...]
}
```

### 5.2 Server bufferspace

Purpose: give the selection service comparable audio without storing songs.

Two stores:

1. **Tail ring** — the last ~15 seconds of the current item as it is relayed to
   the browser. Pinned for that item. Used as the reference window.
2. **Window store** — the first ~15 seconds of up to 4 candidate items. Used as
   candidate windows.

Population:

- The tail ring is filled as a side effect of `GET .../media` for the current
  item. No extra request is needed.
- Candidate windows are fetched by the selection service through the provider
  adapter, using a preview request that stops after ~15 seconds.
- A candidate that later becomes the current item may be re-fetched for full
  playback by the client; a short-lived resolved-URL cache can avoid resolving
  the same track twice. Audio is not persisted.

Capacity:

- Tail: ~15 s for the current item.
- Windows: 4 × ~15 s.
- No full-item span exists server-side.

Eviction:

- The current tail is pinned.
- Candidate windows are evicted when their item leaves the first 4 auto items,
  when the current item changes, on session end, or under memory pressure (LRU
  among non-pinned windows).
- Invalidated windows are marked `EVICTED`, and any in-flight preview fetch is
  cancelled.

Approximate memory per session (compressed provider audio):

| Store | Size |
| --- | --- |
| Tail 15 s @ ~160 kbps | ~300 KB |
| 4 candidate windows | ~1.2 MB |
| Total | ~1.5 MB |

If decoded PCM is used for audio embeddings later, one 15 s window at 48 kHz
stereo 16-bit is ~2.9 MB, so 5 windows is ~14.4 MB per session. That is the main
reason PCM/embedding work is deferred.

### 5.3 Client bufferspace

Purpose: make track transitions feel instant.

Policy:

- Budget: **600 seconds of encoded audio**, configurable.
- Ahead limit: **2 items**, configurable.
- Current item is pinned.
- Fill order: current, next 1, next 2. Stop when either the budget or the item
  count limit is reached.
- If the next song would exceed the remaining budget, buffer it only if it fits
  whole; otherwise leave it for playback-time streaming. The MVP does not buffer
  partial songs ahead.
- The client uses the server's buffer plan; it does not invent its own order.
- On a plan change, keep items still in the plan, abort in-flight fetches for
  items that left it, and evict their buffers.
- On skip/`play_now`, abort immediately and start the new plan.
- Storage is memory-only initially. IndexedDB persistence is future work.
- Refresh: the session ID and position survive, so playback resumes, but the
  audio buffer is re-fetched unless persistent client storage is added.

The client consumes the plan from the snapshot. A separate report-back endpoint
is not required for control and is deferred; if added later it is for
observability only.

### 5.4 Buffer plan and coordination

The server publishes the plan on every snapshot:

```json
"bufferspace": {
  "revision": 12,
  "client": {
    "budget_ms": 600000,
    "ahead_items": 2,
    "plan": [
      { "item_id": "itm_current", "span": "full", "priority": 0, "reason": "current" },
      { "item_id": "itm_next1",   "span": "full", "priority": 1, "reason": "next" },
      { "item_id": "itm_next2",   "span": "full", "priority": 2, "reason": "next" }
    ]
  },
  "server": {
    "tail": { "item_id": "itm_current", "window_ms": 15000, "state": "ready" },
    "candidates": [
      { "item_id": "itm_auto1", "window_ms": 15000, "state": "ready", "score": 0.82 },
      { "item_id": "itm_auto2", "window_ms": 15000, "state": "fetching" }
    ]
  }
}
```

The client plan is derived from queue order:

```
current
+ first pending user item
+ second pending item (user or auto)
```

The server plan is derived from selection:

```
tail = current
candidates = first 4 auto items
```

The plan carries the queue `revision`. A client must discard a plan from an older
revision.

### 5.5 Churn control

Selection must not make the client thrash.

- Selection reorders only the **auto region**.
- Selection commits at most once per current item. It waits for all four
  candidate windows or a short timeout (default 5 s), then fixes the order for
  the rest of that item.
- After commit, the auto order is stable until the current item changes, even if
  a late window would score slightly higher.
- A tie keeps provider order.
- User queue operations still invalidate the plan immediately; that is expected
  churn caused by the user, not by scoring.

This gives the client a stable next-2 to buffer.

### 5.6 Invalidation matrix

| Event | Client bufferspace | Server bufferspace |
| --- | --- | --- |
| Item removed | evict item | evict window; cancel preview |
| Item reordered out of next-2 | evict item | keep if still in first 4 auto; else evict |
| Skip/advance | evict old current if outside plan; keep next items | clear tail for old current; keep candidate windows |
| `play_now` | abort all, rebuild plan | clear tail; cancel displaced candidate jobs |
| Filter change | plan may change | candidate windows may be invalidated |
| Session expiry/delete | client stops using session | free all windows and cancel jobs |
| Server restart | existing buffers may keep playing | all state gone |

---

## 6. Sessions

### 6.1 Identity

- `POST /api/sessions` creates a session and returns `session_id`.
- IDs are opaque (`s_` + random token).
- No auth. The client stores the ID (for a browser, `localStorage` is the
  natural place; a cookie also works).
- Multiple clients = multiple sessions = independent queues.
- If the same session ID is intentionally shared by two tabs, they share one
  queue and playback state. This is allowed but not synchronized at the audio
  level; the MVP makes no attempt to keep two audio elements in lockstep.

### 6.2 Lifetime

- Default idle TTL: 30 minutes.
- Every request touching a session updates `last_seen`.
- A reaper runs every 60 seconds.
- Expiry cancels relay jobs and preview fetches, closes streams, frees windows,
  and drops the queue.
- A request for an expired session returns `410 Gone` with code
  `session_expired`; the client creates a new session.
- `DELETE /api/sessions/{sid}` ends a session explicitly.

### 6.3 Refresh and restart

- Browser refresh: the client restores `session_id`, fetches the snapshot, and
  resumes `current` at `playback.position_ms`. It then re-buffers according to
  the plan.
- Server restart: sessions are gone. The client can continue playing audio it
  already buffered, but cannot advance the queue. It must create a new session
  to continue.

---

## 7. Queue

### 7.1 Item model

```python
class TrackRef(BaseModel):
    provider: str                  # "yt" now, "spotify" later
    track_id: str                  # provider-specific ID
    title: str | None = None
    artist: str | None = None
    year: int | None = None
    duration_ms: int | None = None

class Origin(str, Enum):
    USER = "user"
    AUTO = "auto"

class ItemState(str, Enum):
    QUEUED = "queued"
    CURRENT = "current"
    DONE = "done"
    FAILED = "failed"

class QueueItem(BaseModel):
    item_id: str                   # server-generated, stable
    track: TrackRef
    origin: Origin
    state: ItemState = ItemState.QUEUED
    error: str | None = None
```

The server only needs `provider` + `track_id` to fetch media. The optional
metadata is stored if supplied and echoed for display; the provider may enrich
it later. The client may send title/artist/year/duration when adding a track.

### 7.2 Ordering invariant

```
current (stored separately)
pending = [user items, in user order] + [auto items, in ranked order]
```

User items are never placed behind auto items. Selection only reorders the auto
region. A reorder request is normalized to preserve this invariant before the
snapshot is returned.

### 7.3 Filling the queue

- `max_auto_items` defaults to 10.
- After every queue mutation, `ContentEngine.ensure()` counts auto items and asks
  `CandidateProvider.fill(session, need)` for enough tracks to reach the target.
- The provider respects the session filter, excludes the current item, and
  avoids recent history (a small in-memory list of completed items).
- User items do not count toward `max_auto_items` and are never evicted.
- If the queue is "full" of auto items and the user adds one, the user item is
  added; auto items stay at their maximum. The engine may drop the lowest-ranked
  auto item only when it needs room for a better auto item.

### 7.4 User operations

Add modes:

| Mode | Behavior |
| --- | --- |
| `end` | Append after existing user items, before auto items. |
| `next` | Insert at the front of the user region. |
| `now` | Replace `current`; the previous current is marked done. The client aborts and switches. |
| `auto` | Internal only; used by the content engine. |

- Remove: removes a pending item. Removing the current item is rejected; use
  skip/advance.
- Reorder: accepts the full pending `item_ids` list, validates the exact set,
  then normalizes user items first. User-pinned auto items may be reordered
  within the auto region.
- Clear: not in the MVP API; delete/recreate the session instead. Can be added
  later.

### 7.5 Playback state

```json
{ "status": "playing", "position_ms": 42000, "item_id": "itm_..." }
```

- The client updates this on pause/resume and periodically while playing, so a
  refresh can resume.
- `status` is one of `stopped`, `playing`, `paused`.
- The server treats it as reported state; it does not try to drive a server-side
  clock in the MVP.

---

## 8. Media path

### 8.1 Relay

Confirmed: media goes browser ← server ← provider.

```
GET /api/sessions/{sid}/items/{item_id}/media
```

- Validates the session and that the item belongs to it.
- Resolves the provider track through `MediaProvider`.
- Streams upstream bytes to the client as they arrive.
- Sets the provider's content type.
- If the item is current, tees the stream into the server tail ring.
- Closing the client connection cancels the upstream fetch.
- No full-item server buffer or file is created.

### 8.2 Provider contract

```python
class MediaProvider(Protocol):
    def open(self, track: TrackRef) -> MediaStream: ...
    def preview(self, track: TrackRef, seconds: int) -> AudioWindow: ...
```

`MediaStream` yields bytes and exposes a content type and an optional duration.

MVP implementation: `YtDlpProvider`.

- Resolves a provider-specific ID or search query with yt-dlp.
- `open()` runs yt-dlp and yields stdout.
- `preview()` fetches only the first ~15 seconds, for example with
  `--download-sections` or a byte/time cutoff.
- A short-lived resolved-URL cache may avoid resolving the same track twice
  between preview and playback. Only metadata/URLs are cached, never audio.

Future: `SpotifyProvider`, a direct-CDN adapter, or a local-file adapter.

### 8.3 HTTP behavior

- `200` with chunked transfer while streaming.
- `Content-Type` from the provider.
- `Cache-Control: no-store`.
- `X-Cobra-Item-Id` for debugging.
- No `Range` support in the MVP. The client buffers the whole item and seeks
  locally. A range-capable adapter can be added when seeking-before-complete is
  required.
- Upstream failure returns `502` with a machine-readable code.

---

## 9. Selection

### 9.1 Interfaces

```python
class CandidateProvider(Protocol):
    def fill(self, session: Session, count: int) -> list[TrackRef]: ...

class MatchScorer(Protocol):
    def score(
        self,
        reference: AudioWindow | None,
        candidate: AudioWindow | None,
        reference_meta: TrackRef,
        candidate_meta: TrackRef,
    ) -> float: ...
```

- `CandidateProvider` supplies auto tracks. MVP: `FilterGraphProvider`, which
  uses the existing `DbHelper` + `FilterController` and random selection.
- `MatchScorer` returns 0..1. MVP: `MetadataScorer`, comparing filter/genre/
  metadata proximity. It is a placeholder with a stable interface.
- `SelectionService` orchestrates windows, scoring, and auto ordering.

### 9.2 Flow

1. Candidate pool = the first 4 auto items in `pending`.
2. For each, `ServerBufferspace` ensures a `HEAD_15S` window.
3. Reference = `TAIL_15S` of the current relay. If not ready, use metadata only.
4. Score each candidate.
5. Commit an order for the auto region once per current item:
   - wait for all 4 windows or a 5-second timeout;
   - sort by score, stable on ties;
   - keep the order fixed until the current item changes.
6. The top auto items define the auto-region order. They become part of the
   client's next-2 only when no user items are pending ahead of them; user items
   always take the client's next slots first.
7. Re-run when the current item changes or the auto pool drops below 4.

Selection never blocks queue filling or media serving. If windows are not ready,
the provider order remains valid and the client can still buffer.

### 9.3 Failure behavior

- A failed candidate window gets no score and sorts after ready candidates.
- A provider failure during selection does not fail the queue; the candidate
  remains in provider order.
- A failed current media relay marks the item `FAILED`; the client reports
  advance/failure and the server promotes the next item.

### 9.4 Future audio scoring

The same interface accepts decoded PCM windows. Essentia or another embedder can
implement `MatchScorer` without changing the queue, bufferspace, or API.

---

## 10. Playback lifecycle

### 10.1 Start

- The content engine fills the queue; if there is no current item, the head of
  `pending` becomes current.
- The snapshot includes current + plan.
- The client fetches current + next items and starts playback when current is
  ready.

### 10.2 End of track

- The client detects the media ended and calls
  `POST /api/sessions/{sid}/queue/advance` with the `item_id` and optional
  `position_ms`.
- If the item is current, the server marks it `DONE`, promotes the next pending
  item to `current`, updates playback state, bumps revision.
- Repeated calls for an already-done item are idempotent.
- If the item is not current, return `409` with the current snapshot.
- If no next item exists, current becomes `null`, status becomes `stopped`.
- The server does not run a duration timer in the MVP; the client is the clock.
  A fallback timer can be added later.

### 10.3 Skip and play-now

- `skip` is the same transition as advance but user-initiated; it validates
  current and promotes the next item.
- `play_now` replaces current immediately. The old current is marked `DONE`.
  The server invalidates its tail, cancels displaced preview jobs, and the
  client aborts its media request and rebuilds the plan.

### 10.4 Replay

- `POST /api/sessions/{sid}/playback/replay` restarts the current item at
  position 0.
- The server sets `position_ms = 0`; the client seeks its buffered current item
  to the start.
- The MVP has no previous-track/history stack. "Replay" means current-item
  restart. A history stack is future work.

### 10.5 Pause/resume

- `PUT /api/sessions/{sid}/playback` with `{status, position_ms}`.
- This is client state reported to the server for refresh/resume.
- The server does not pause audio itself.

---

## 11. API

Base path: `/api`. All mutating responses return the full snapshot.

### 11.1 Session

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/sessions` | Create session |
| GET | `/sessions/{sid}` | Snapshot, including buffer plan |
| DELETE | `/sessions/{sid}` | Delete session and free resources |
| POST | `/sessions/{sid}/heartbeat` | Touch TTL |

Create response:

```json
{ "session_id": "s_...", "snapshot": { "...": "..." } }
```

### 11.2 Filter

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/sessions/{sid}/filter` | Read the session filter |
| PUT | `/sessions/{sid}/filter` | Set the filter used by auto selection |

### 11.3 Queue

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/sessions/{sid}/queue/items` | Add a track |
| DELETE | `/sessions/{sid}/queue/items/{item_id}` | Remove a pending item |
| PUT | `/sessions/{sid}/queue/order` | Reorder pending items |
| POST | `/sessions/{sid}/queue/advance` | Current ended |
| POST | `/sessions/{sid}/queue/skip` | User skip |

Add request:

```json
{
  "track": {
    "provider": "yt",
    "track_id": "dQw4w9WgXcQ",
    "title": "Example",
    "artist": "Example Artist",
    "year": 1987,
    "duration_ms": 213000
  },
  "mode": "end"
}
```

`mode`: `end` | `next` | `now` (`auto` is internal).

Advance request:

```json
{ "item_id": "itm_...", "position_ms": 213000 }
```

Reorder request:

```json
{ "item_ids": ["itm_a", "itm_b", "itm_c"] }
```

### 11.4 Playback

| Method | Path | Purpose |
| --- | --- | --- |
| PUT | `/sessions/{sid}/playback` | Report status/position |
| POST | `/sessions/{sid}/playback/replay` | Restart current item |

`PUT` body:

```json
{ "status": "playing", "position_ms": 42000, "item_id": "itm_..." }
```

### 11.5 Media

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/sessions/{sid}/items/{item_id}/media` | Relay audio bytes |

### 11.6 Selection (internal/debug)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/sessions/{sid}/selection` | Candidate windows, readiness, scores |
| POST | `/sessions/{sid}/selection/refresh` | Force refill/rescore |

### 11.7 Health

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness, provider status, active sessions |

### 11.8 Snapshot

```json
{
  "session_id": "s_...",
  "revision": 12,
  "current": {
    "item_id": "itm_...",
    "track": { "provider": "yt", "track_id": "...", "title": "..." }
  },
  "pending": [
    { "item_id": "itm_...", "track": { "...": "..." }, "origin": "user" },
    { "item_id": "itm_...", "track": { "...": "..." }, "origin": "auto" }
  ],
  "playback": { "status": "playing", "position_ms": 42000 },
  "bufferspace": {
    "revision": 12,
    "client": {
      "budget_ms": 600000,
      "ahead_items": 2,
      "plan": [
        { "item_id": "itm_...", "span": "full", "priority": 0, "reason": "current" },
        { "item_id": "itm_...", "span": "full", "priority": 1, "reason": "next" }
      ]
    },
    "server": {
      "tail": { "item_id": "itm_...", "window_ms": 15000, "state": "ready" },
      "candidates": [
        { "item_id": "itm_...", "window_ms": 15000, "state": "ready", "score": 0.82 }
      ]
    }
  },
  "config": {
    "max_auto_items": 10,
    "client_buffer_seconds": 600,
    "client_buffer_ahead_items": 2,
    "selection_candidates": 4,
    "selection_window_seconds": 15,
    "session_ttl_seconds": 1800
  },
  "expires_in_seconds": 1730
}
```

---

## 12. Error responses

| Status | Code | Meaning |
| --- | --- | --- |
| 400 | `invalid_request` | Malformed payload or invalid mode |
| 404 | `session_not_found` | Unknown session ID |
| 404 | `item_not_found` | Item is not in the session queue |
| 409 | `stale_current` | Advance/skip item is not current |
| 409 | `queue_conflict` | Reorder set no longer matches pending items |
| 410 | `session_expired` | Session TTL elapsed |
| 422 | `validation_error` | Schema validation failed |
| 502 | `provider_error` | Upstream media provider failed |

Error body:

```json
{ "error": { "code": "stale_current", "message": "Item is not current" }, "snapshot": { "...": "..." } }
```

Where a snapshot is included, the client adopts it before retrying.

---

## 13. Concurrency and resources

- Worker model: a thread pool around blocking provider/process I/O.
- Job priorities:

```text
USER_MEDIA       0   # bytes the client is waiting for
USER_PREFETCH    1   # next-2 media
AUTO_MEDIA       2
SELECTION_WINDOW 3
SELECTION_SCORE  4
```

- Media always outranks selection.
- Default caps (all configurable):
  - global upstream fetches: 12
  - per session media streams: 3 (current + 2 ahead)
  - per session selection fetches: 2
- No state lock is held during subprocess or network I/O. Worker completion only
  takes the lock to update state and notify.
- Skip, play-now, item removal, session expiry, and client disconnect cancel
  relevant jobs cooperatively.
- A selection job that is cancelled releases its reservation and leaves the
  candidate unscored; provider order remains valid.
- Session reaper runs every 60 s and frees all per-session resources.

---

## 14. Build plan

### Phase 0 — repair the existing tree

- Replace stale `stream_manager` imports with the current streaming module.
- Remove or restore the deleted `tracks` router; register only existing routes.
- Fix `schemas.py` / `queue.py` missing imports.
- Remove mpv/CLI from the web path.

### Phase 1 — sessions, queue, buffer plan

- `SessionManager`, `QueueState`, revisions, TTL, filter.
- Session CRUD, heartbeat.
- Add/remove/reorder/advance/skip/playback/replay.
- `ContentEngine` + `FilterGraphProvider` auto fill.
- `BufferPlanner` producing client/server plans.
- Snapshot contract.
- No audio yet; tests for ordering, priority, idempotency, TTL.

### Phase 2 — relay and server bufferspace

- `MediaProvider` + `YtDlpProvider`.
- Media endpoint, cancellation, content type.
- Tail ring for current.
- Candidate window fetch and store.
- Fake provider tests for streaming, aborts, tail capture.

### Phase 3 — selection framework

- `SelectionService` with four windows, metadata scorer, commit rule.
- Auto-region ranking and failure behavior.
- Selection debug endpoints.
- Tests for stable ordering, tie-break, eviction, user priority.

### Phase 4 — hardening

- Concurrency caps, reaper, structured logging.
- API integration tests.
- Optional SSE for snapshots/readiness.
- Later: audio scoring, Spotify provider, persistent sessions, scaling.

---

## 15. Testing plan

Not required immediately, but the design must be testable.

- Fake `MediaProvider` with deterministic bytes and controllable delays.
- Fake `CandidateProvider` with a fixed pool.
- Fake `MatchScorer` with fixed scores.
- Unit tests:
  - queue ordering and normalization
  - user priority and auto fill
  - revision increments
  - idempotent advance, stale-current conflict
  - session TTL expiry
  - buffer plan derivation
  - selection stability and tie-break
  - eviction and invalidation
- Integration tests with FastAPI `TestClient`:
  - create session → add tracks → snapshot
  - media relay aborts
  - advance promotes next
  - selection windows and debug endpoint
  - expired session returns 410
- Manual: real yt-dlp provider with a known video ID.

---

## 16. Decision log

| # | Decision | Rationale |
| --- | --- | --- |
| 1 | Browser plays audio; no mpv | Product is browser-first; mpv was only a test tool. |
| 2 | Media relayed through the server | Avoids third-party CORS/URL-expiry issues and lets the server capture the current tail for matching. |
| 3 | Server stores no full tracks | Only selection windows are needed server-side; saves disk/memory. |
| 4 | Client buffers full items, 10 min / current + 2 ahead | Needed for instant transitions; client is the playback owner. |
| 5 | Server buffers 15 s tail + 4 × 15 s candidate windows | Enough for audio comparison; fixed for now. |
| 6 | Bufferspace is a shared contract, not two ad-hoc caches | Same item keys, state machine, priority, invalidation, and plan on both sides. |
| 7 | Per-session queue, no auth | MVP is local/internal; multiple clients get independent sessions. |
| 8 | Sessions in memory, 30 min idle TTL | Simple, no persistence requirements; refresh resumes via session ID. |
| 9 | User items structurally before auto items | Guarantees user priority without race conditions. |
| 10 | Auto region filled to 10, user items never evicted | Keeps radio flowing; user overrides are absolute. |
| 11 | Client-driven advance with server validation | Browser owns the clock; server stays authoritative for queue transitions. |
| 12 | Selection commits once per current item | Prevents client buffer thrash from late scores. |
| 13 | Matching framework now, metadata scorer as placeholder | Exact algorithm is undecided; structure and windows are ready for Essentia later. |
| 14 | Polling snapshots in the MVP; SSE later | Minimal API surface; revision/poll model is sufficient. |
| 15 | No HTTP Range in the MVP | Client buffers full items and seeks locally; range can be added with an adapter. |
| 16 | Replay = restart current item | No history/previous stack in scope. |

---

## 17. Future work

These are deliberately deferred, not forgotten:

- SSE (`GET /api/events`) for push snapshots and buffer readiness.
- IndexedDB client buffers so a refresh does not rebuffer.
- Client buffer status reporting (observability only).
- Essentia/audio-embedding scorer behind `MatchScorer`.
- Spotify provider and provider-specific auth/URL handling.
- Persistent sessions/queues across server restarts.
- Horizontal scaling with sticky sessions or external session storage.
- HTTP Range / seeking before a full item is buffered.
- Cross-tab audio/queue synchronization.
- Previous-track history and a true replay/back stack.
- Search-result validation and canonical track mapping.
- Metrics: time-to-first-byte, buffer depth, prefetch hit rate, selection latency.

---

## 18. Appendix — confirmed answers that shaped this design

- Audio goes through the browser; mpv was a test tool and is not part of the
  server design.
- Frontend is a throwaway prototype; the deliverable is the server/internal API.
- Multiple clients exist simultaneously; each has its own queue.
- Local deployment for now; no auth in scope.
- Playback state survives a browser refresh; after a server restart only already
  buffered client audio can continue.
- The client buffer is a fixed, configurable budget (about 10 minutes), holding
  the current track and up to 2 ahead.
- The client is a web app.
- The client seeks within buffered audio.
- The server's selection buffer uses the end of the current track and the
  beginning of candidates.
- The server prefetches only for selection, not full playback; the client
  prefetches and buffers full audio.
- Skipping replaces the client's buffer plan with the new next songs.
- Queue items are keyed by track ID + source/provider; display metadata is
  optional.
- Auto selection fills the queue; the target is configurable (default 10).
- Users can reorder, add, and remove tracks.
- The queue is always filled until its auto target is full.
- The concept of "match" is broad; the exact algorithm is future work, but the
  buffering/selection framework is required now.
- Auto picks respect the filter.
- Essentia may be used later.
- A third-party provider supplies audio (yt-dlp/YouTube now, Spotify later).
- The provider will change; the API must not depend on yt-dlp specifics.
- Horizontal scaling is expected eventually but is out of scope now.
- Unit and integration tests are expected later.
