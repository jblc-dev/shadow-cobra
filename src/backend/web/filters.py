"""Thin glue around the existing FilterController."""

from fastapi import HTTPException

from backend import FilterController
from backend.web.session import SessionState

FILTER_FIELDS = (
    "popularity",
    "danceability",
    "energy",
    "tempo",
    "year",
    "genre",
    "bpm",
)


def apply_filter(filter_: FilterController, values: dict) -> None:
    for prop, value in values.items():
        if value is None:
            continue
        if prop == "genre":
            filter_.set_property(prop, value)
            continue
        if len(value) != 2:
            raise HTTPException(
                status_code=400,
                detail=f"{prop} must contain exactly two numbers",
            )
        filter_.set_property(prop, value[0], value[1])


def build_filter(values: dict) -> FilterController:
    filter_ = FilterController()
    try:
        apply_filter(filter_, values)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return filter_


def filter_from_session(session: SessionState) -> FilterController:
    return build_filter(session.filter or {})


def serialize_filter(filter_: FilterController) -> dict:
    return {name: getattr(filter_, name) for name in FILTER_FIELDS}
