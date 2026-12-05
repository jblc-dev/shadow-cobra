import secrets
import threading
from dataclasses import dataclass, field

from fastapi import Request, Response

SESSION_COOKIE = "cobra_session"

USER_SOURCE = "user"
AUTO_SOURCE = "auto"


@dataclass
class QueueItem:
    track_id: str
    source: str = USER_SOURCE


@dataclass
class SessionState:
    filter: dict | None = None
    queue: list[QueueItem] = field(default_factory=list)
    _lock: threading.Lock = field(
        default_factory=threading.Lock,
        repr=False,
        compare=False,
    )

    def add_track(self, track_id: str, source: str = USER_SOURCE) -> None:
        with self._lock:
            item = QueueItem(track_id=track_id, source=source)
            if source == USER_SOURCE:
                index = next(
                    (
                        position
                        for position, existing in enumerate(self.queue)
                        if existing.source != USER_SOURCE
                    ),
                    len(self.queue),
                )
                self.queue.insert(index, item)
            else:
                self.queue.append(item)

    def remove_track(self, track_id: str) -> None:
        with self._lock:
            self.queue = [
                item for item in self.queue if item.track_id != track_id
            ]

    def reorder_queue(self, track_ids: list[str]) -> None:
        with self._lock:
            by_id = {item.track_id: item for item in self.queue}
            if len(by_id) != len(track_ids) or set(by_id) != set(track_ids):
                raise ValueError("track_ids must match the current queue")

            requested = [by_id[track_id] for track_id in track_ids]
            self.queue = [
                item for item in requested if item.source == USER_SOURCE
            ] + [
                item for item in requested if item.source != USER_SOURCE
            ]

    def pop_next(self) -> QueueItem | None:
        with self._lock:
            if not self.queue:
                return None
            return self.queue.pop(0)

    def queue_snapshot(self) -> list[dict]:
        with self._lock:
            return [
                {"track_id": item.track_id, "source": item.source}
                for item in self.queue
            ]


def load_session(request: Request, response: Response) -> SessionState:
    sessions: dict[str, SessionState] = request.app.state.sessions
    session_id = request.cookies.get(SESSION_COOKIE)
    if session_id:
        state = sessions.get(session_id)
        if state is not None:
            return state

    session_id = secrets.token_urlsafe(32)
    state = SessionState()
    sessions[session_id] = state
    response.set_cookie(SESSION_COOKIE, session_id, httponly=True, samesite="lax")
    return state
