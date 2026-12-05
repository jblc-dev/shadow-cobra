from fastapi import Request, Response

from backend import DbHelper
from backend.web.session import SessionState, load_session


def get_db(request: Request) -> DbHelper:
    return request.app.state.db


def get_db_lock(request: Request):
    return request.app.state.db_lock


def get_session(request: Request, response: Response) -> SessionState:
    return load_session(request, response)
