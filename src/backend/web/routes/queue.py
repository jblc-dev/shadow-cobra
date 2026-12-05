from fastapi import APIRouter, Depends, HTTPException

from backend import DbHelper
from backend.web.deps import get_db, get_db_lock, get_session
from backend.web.filters import filter_from_session
from backend.web.session import SessionState
from backend.web.schemas import Queue

router = APIRouter(tags=["tracks"])

@router.get("/queue/")
def get_queue(session: SessionState = Depends(get_session)):
    return {"queue": session.queue}

@router.post("/queue/add")
def add_to_queue(payload: TrackAddRequest, session: SessionState = Depends(get_session)):
    session.add_track(payload.track_id, source=payload.source)
    return {"status": "success", "queue": session.queue}

@router.delete("/queue/remove/{track_id}")
def remove_from_queue(track_id: str, session: SessionState = Depends(get_session)):
    session.remove_track(track_id)
    return {"status": "success", "queue": session.queue}

@router.post("/queue/order")
def update_queue_order(payload: ReorderQueueRequest, session: SessionState = Depends(get_session)):
    session.reorder_queue(payload.track_ids)
    return {"status": "success", "queue": session.queue}
