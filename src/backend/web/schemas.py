from pydantic import BaseModel, Field


class Filter_parameters(BaseModel):
    popularity: list[int | float] | None = None
    danceability: list[int | float] | None = None
    energy: list[int | float] | None = None
    tempo: list[int | float] | None = None
    year: list[int] | None = None
    genre: str | None = None
    bpm: list[int | float] | None = None


class TrackAddRequest(BaseModel):
    track_id: str = Field(min_length=1)


class ReorderQueueRequest(BaseModel):
    track_ids: list[str]
