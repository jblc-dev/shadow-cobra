from dataclasses import asdict

from fastapi import APIRouter, Depends, HTTPException

from backend.web.deps import get_session
from backend.web.schemas import ReorderQueueRequest, TrackAddRequest
from backend.web.session import USER_SOURCE, SessionState

router = APIRouter(tags=["queue"])


def _queue_response(session: SessionState) -> dict:
    return {"queue": session.queue_snapshot()}


@router.get("/queue/")
def get_queue(session: SessionState = Depends(get_session)) -> dict:
    session.fill_queue()
    return _queue_response(session)


@router.post("/queue/add")
def add_to_queue(
    payload: TrackAddRequest,
    session: SessionState = Depends(get_session),
) -> dict:
    session.add_track(payload.track_id, source=USER_SOURCE)
    session.fill_queue()
    return {"status": "success", **_queue_response(session)}


@router.delete("/queue/remove/{track_id}")
def remove_from_queue(
    track_id: str,
    session: SessionState = Depends(get_session),
) -> dict:
    session.remove_track(track_id)
    session.fill_queue()
    return {"status": "success", **_queue_response(session)}


@router.post("/queue/order")
def update_queue_order(
    payload: ReorderQueueRequest,
    session: SessionState = Depends(get_session),
) -> dict:
    try:
        session.reorder_queue(payload.track_ids)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    session.fill_queue()
    return {"status": "success", **_queue_response(session)}


@router.post("/queue/next")
def next_track(session: SessionState = Depends(get_session)) -> dict:
    item = session.pop_next()
    session.fill_queue()
    return {
        "item": asdict(item) if item is not None else None,
        **_queue_response(session),
    }
