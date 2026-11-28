import argparse
import json
import logging
import math
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from fastapi import FastAPI

from backend import DbHelper, FilterController

from fastapi import FastAPI
import uvicorn
from pydantic import BaseModel

class Filter_parameters(BaseModel):
    popularity: list[int |float] | None
    danceability: list[int |float] | None
    energy: list[int |float] | None
    tempo: list[int |float] | None
    year: list[int] | None
    genre: str | None
    bpm: list[int |float] | None | None

app = FastAPI()

@app.post("/random/")
async def get_track_random(parm: Filter_parameters,num_tracks:int):
    

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Cobra backend API")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8777)
    parser.add_argument(
        "--app",
        default=None
    )
    args = parser.parse_args()

    uvicorn.run("main:app", host=args.host, port=args.port, reload=True)
