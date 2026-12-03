from fastapi import APIRouter, Depends

from backend import DbHelper
from backend.web.deps import get_db

router = APIRouter(tags=["health"])


@router.get("/health")
def health(db: DbHelper = Depends(get_db)) -> dict:
    return {"ok": True, "tracks": len(db.tracks)}
