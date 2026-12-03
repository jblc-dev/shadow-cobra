import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend import DbHelper
from backend.web.errors import install_error_handlers
from backend.web.routes import filter, health, stream, tracks


def create_app(db_path: str | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.db = DbHelper(db_path)
        app.state.db_lock = threading.Lock()
        app.state.sessions = {}
        yield

    app = FastAPI(lifespan=lifespan)
    install_error_handlers(app)

    for router in (health.router, filter.router, tracks.router, stream.router):
        app.include_router(router)

    return app
