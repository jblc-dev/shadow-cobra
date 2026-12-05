import random
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from backend.db.helper import DbHelper
    from backend.web.session import SessionState


DEFAULT_QUEUE_SIZE = 10


class Engine:
    """Minimal content engine: keep the queue filled with random tracks."""

    def __init__(self, db: "DbHelper", target: int = DEFAULT_QUEUE_SIZE):
        self.db = db
        self.target = target

    def fill_queue(self, session: "SessionState") -> None:
        queue = session.queue_snapshot()
        if len(queue) >= self.target or not self.db.tracks:
            return

        queued = {item["track_id"] for item in queue}
        candidates = [
            track_id for track_id in self.db.tracks if track_id not in queued
        ]
        needed = self.target - len(queue)
        if not candidates:
            return

        for track_id in random.sample(candidates, k=min(needed, len(candidates))):
            session.add_auto_track(track_id)
