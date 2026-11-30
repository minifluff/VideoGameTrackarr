from collections.abc import Callable

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_session_factory
from app.services import job_registry, players_fill_jobs
from app.services.exceptions import ConflictError

# Settings -> Local Player Counts. No lab gating in the fork: the feature is always on.
router = APIRouter(
    prefix="/api/local-player-counts",
    tags=["local-player-counts"],
    dependencies=[Depends(get_current_user)],
)


@router.post("/look-up-again", status_code=status.HTTP_202_ACCEPTED)
def look_up_again(session_factory: Callable[[], Session] = Depends(get_session_factory)) -> None:
    """Starts the Fill in player counts job for the games it already filled in too, in case
    PCGamingWiki or Steam has changed since; a plain run skips them. 409 while it's running."""
    players_fill_jobs.request_refresh()
    try:
        job_registry.trigger_run(players_fill_jobs.JOB_PLAYERS_FILL, session_factory)
    except ConflictError:
        players_fill_jobs.cancel_refresh()
        raise
