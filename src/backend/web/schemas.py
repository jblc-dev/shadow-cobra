from pydantic import BaseModel


class Filter_parameters(BaseModel):
    popularity: list[int | float] | None = None
    danceability: list[int | float] | None = None
    energy: list[int | float] | None = None
    tempo: list[int | float] | None = None
    year: list[int] | None = None
    genre: str | None = None
    bpm: list[int | float] | None = None

class TrackAddRequest(BaseModel):
    track_id: str
    source: str = "user" 

class ReorderQueueRequest(BaseModel):
    track_ids: List[str] 