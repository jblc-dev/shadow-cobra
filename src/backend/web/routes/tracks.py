from fastapi import APIRouter, Depends, HTTPException

from backend import DbHelper
from backend.web.deps import get_db, get_db_lock, get_session
from backend.web.filters import filter_from_session
from backend.web.session import SessionState

router = APIRouter(tags=["tracks"])


@router.get("/random/")
def random_track(
    session: SessionState = Depends(get_session),
    db: DbHelper = Depends(get_db),
    db_lock=Depends(get_db_lock),
) -> dict:
    filter_ = filter_from_session(session)

    with db_lock:
        db.filter_tracks(filter_)
        track = db.get_track_random()

    if track is None:
        raise HTTPException(
            status_code=404,
            detail="No tracks match the current filter",
        )

    return {
        **track,
        "stream_url": f"/stream/{track['track_id']}",
    }
