import secrets
from dataclasses import dataclass

from fastapi import Request, Response

SESSION_COOKIE = "cobra_session"


@dataclass
class SessionState:
    filter: dict | None = None


def load_session(request: Request, response: Response) -> SessionState:
    sessions: dict[str, SessionState] = request.app.state.sessions
    session_id = request.cookies.get(SESSION_COOKIE)
    if session_id:
        state = sessions.get(session_id)
        if state is not None:
            return state

    session_id = secrets.token_urlsafe(32)
    state = SessionState()
    sessions[session_id] = state
    response.set_cookie(SESSION_COOKIE, session_id, httponly=True, samesite="lax")
    return state
