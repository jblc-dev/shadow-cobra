from fastapi import APIRouter, Depends

from backend.web.deps import get_session
from backend.web.filters import build_filter, filter_from_session, serialize_filter
from backend.web.schemas import Filter_parameters
from backend.web.session import SessionState

router = APIRouter(tags=["filter"])


@router.get("/filter/")
def get_filter(session: SessionState = Depends(get_session)) -> dict:
    filter_ = filter_from_session(session)
    return {"ok": True, "filter": serialize_filter(filter_)}


@router.post("/filter/")
def set_filter(
    parm: Filter_parameters,
    session: SessionState = Depends(get_session),
) -> dict:
    filter_ = build_filter(parm.model_dump())
    session.filter = serialize_filter(filter_)
    return {"ok": True, "filter": session.filter}
