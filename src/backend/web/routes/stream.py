from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask

from backend import DbHelper, StreamWorker
from backend.web.deps import get_db

router = APIRouter(tags=["stream"])

CHUNK_SIZE = 16 * 1024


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
        worker._cleanup()
        raise HTTPException(status_code=502, detail="Could not start stream") from exc

    stream = worker.take_stream()
    if stream is None:
        worker._cleanup()
        raise HTTPException(status_code=502, detail="Could not start stream")

    def audio():
        try:
            while chunk := stream.read1(CHUNK_SIZE):
                yield chunk
        finally:
            worker._cleanup()

    return StreamingResponse(
        audio(),
        media_type="audio/webm",
        headers={"Cache-Control": "no-store"},
        background=BackgroundTask(worker._cleanup),
    )
