from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from backend import DbHelper, StreamWorker
from backend.web.deps import get_db

router = APIRouter(tags=["stream"])


@router.get("/stream/{track_id}")
def stream_track(
    track_id: str,
    db: DbHelper = Depends(get_db),
) -> StreamingResponse:
    track = db.tracks.get(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Unknown track")

    query = f"{track['artist_name']} {track['track_name']}"
    worker = StreamWorker()
    try:
        worker.start(query)
    except OSError as exc:
        raise HTTPException(status_code=502, detail="Could not start stream") from exc

    stream = worker.take_stream()
    if stream is None:
        worker._cleanup()
        raise HTTPException(status_code=502, detail="Could not start stream")

    def audio():
        try:
            while chunk := stream.read(64 * 1024):
                yield chunk
        finally:
            worker._cleanup()

    return StreamingResponse(audio(), media_type="audio/webm")
