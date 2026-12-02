"""Finding #12: no lock around GOG/Epic token refresh.

Two callers presenting the same stored refresh token at once spend it twice —
the second gets an auth error telling the user to reconnect. These tests model
the production shape, not a convenient one: the fake token endpoints issue
single-use tokens (a spent token is a 400, exactly like GOG/Epic), and the two
concurrent callers run on separate sessions on the same database, the way the
import job's thread-session and the API request's session do in production.
"""

import asyncio
from urllib.parse import parse_qs

import httpx
import respx
from sqlalchemy.orm import Session

from app.models.system import User
from app.services import epic_service, gog_service, token_refresh
from app.services.epic_client import EPIC_LIBRARY_URL, EPIC_OAUTH_URL, EpicClient
from app.services.gog_client import GOG_AUTH_BASE, GogAuthError, GogClient


def _rotating_token_handler(state: dict):
    """A fake OAuth token endpoint where each refresh token is single-use: the
    first presentation of the live token rotates it, any other presentation is a
    400 (spent). `state` tracks the live token, every presented token, and how
    many rotations happened."""

    def handler(request: httpx.Request) -> httpx.Response:
        if "refresh_token" in request.url.params:
            presented = request.url.params["refresh_token"]
        else:
            presented = parse_qs(request.content.decode()).get("refresh_token", [None])[0]
        state["presented"].append(presented)
        if presented != state["live"]:
            return httpx.Response(400, json={"error": "invalid_grant"})
        state["rotations"] += 1
        state["live"] = f"refresh-{state['rotations'] + 1}"
        return httpx.Response(
            200,
            json={
                "access_token": f"access-{state['rotations'] + 1}",
                "expires_in": 3600,
                "token_type": "Bearer",
                "refresh_token": state["live"],
                "user_id": "424242",
                "account_id": "account-1",
            },
        )

    return handler


@respx.mock
async def test_gog_two_concurrent_refreshes_both_succeed(db_session, test_user):
    """The race, fixed: two callers refreshing the same stored GOG token at once
    both get their data and the stored token ends up the live head of the chain
    — no auth error on the second caller, and the original token is presented
    exactly once (never double-spent)."""
    user_id = test_user.id
    test_user.gog_refresh_token = "refresh-1"
    db_session.commit()
    state = {"live": "refresh-1", "presented": [], "rotations": 0}
    respx.get(f"{GOG_AUTH_BASE}/token").mock(side_effect=_rotating_token_handler(state))
    respx.get("https://embed.gog.com/account/getFilteredProducts").mock(
        return_value=httpx.Response(
            200, json={"totalPages": 1, "products": [{"id": 1207658695, "title": "The Witcher 3"}]}
        )
    )

    async def _call(engine):
        session = Session(bind=engine)
        try:
            user = session.get(User, user_id)
            async with gog_service.locked_client(session, user) as client:
                return await client.get_owned_library()
        finally:
            session.close()

    first, second = await asyncio.gather(_call(db_session.bind), _call(db_session.bind))

    assert [game.product_id for game in first] == [1207658695]
    assert [game.product_id for game in second] == [1207658695]
    assert state["presented"] == ["refresh-1", "refresh-2"]
    assert state["rotations"] == 2
    db_session.expire_all()
    assert db_session.get(User, user_id).gog_refresh_token == "refresh-3"


@respx.mock
async def test_gog_two_concurrent_refreshes_without_the_lock_second_fails(db_session, test_user):
    """Control: the same two callers without the lock reproduce the race — one
    wins the single-use token and the other gets GogAuthError. This is what the
    test above proves the fix prevents."""
    test_user.gog_refresh_token = "refresh-1"
    db_session.commit()
    state = {"live": "refresh-1", "presented": [], "rotations": 0}
    respx.get(f"{GOG_AUTH_BASE}/token").mock(side_effect=_rotating_token_handler(state))
    respx.get("https://embed.gog.com/account/getFilteredProducts").mock(
        return_value=httpx.Response(
            200, json={"totalPages": 1, "products": [{"id": 1207658695, "title": "The Witcher 3"}]}
        )
    )

    async def _raw_call():
        client = GogClient(refresh_token="refresh-1")
        try:
            return await client.get_owned_library()
        finally:
            await client.aclose()

    first, second = await asyncio.gather(_raw_call(), _raw_call(), return_exceptions=True)

    successes = [result for result in (first, second) if isinstance(result, list)]
    failures = [result for result in (first, second) if isinstance(result, GogAuthError)]
    assert len(successes) == 1 and len(failures) == 1
    assert state["presented"] == ["refresh-1", "refresh-1"]
    assert state["rotations"] == 1


@respx.mock
async def test_epic_two_concurrent_refreshes_both_succeed(db_session, test_user):
    """Same shape for Epic: two callers refreshing the same stored token at once
    both get their data and the stored token ends up the live head of the chain."""
    user_id = test_user.id
    test_user.epic_refresh_token = "refresh-1"
    db_session.commit()
    state = {"live": "refresh-1", "presented": [], "rotations": 0}
    respx.post(EPIC_OAUTH_URL).mock(side_effect=_rotating_token_handler(state))
    respx.get(EPIC_LIBRARY_URL).mock(return_value=httpx.Response(200, json={"records": [], "responseMetadata": {}}))

    async def _call(engine):
        session = Session(bind=engine)
        try:
            user = session.get(User, user_id)
            async with epic_service.locked_client(session, user) as client:
                return await client.get_owned_games()
        finally:
            session.close()

    first, second = await asyncio.gather(_call(db_session.bind), _call(db_session.bind))

    assert first == []
    assert second == []
    assert state["presented"] == ["refresh-1", "refresh-2"]
    assert state["rotations"] == 2
    db_session.expire_all()
    assert db_session.get(User, user_id).epic_refresh_token == "refresh-3"


def test_gog_persist_is_compare_and_swap(db_session, test_user):
    """A stale client's save must not clobber a newer rotation: the write only
    lands when the stored token still equals the token the client was built from.
    This is what makes the import's second, post-phase-2 save safe."""
    test_user.gog_refresh_token = "refresh-1"
    db_session.commit()
    client = GogClient(refresh_token="refresh-1")
    client._refresh_token = "refresh-1b"  # as if it had refreshed

    # Another caller rotated past this client while it ran.
    test_user.gog_refresh_token = "refresh-2"
    db_session.commit()
    gog_service.persist_refresh_token(db_session, test_user, client)
    db_session.expire_all()
    assert db_session.get(User, test_user.id).gog_refresh_token == "refresh-2"

    # Positive case: the stored token still equals the one this client started
    # from, so its rotation is the next head and the write lands.
    other = GogClient(refresh_token="refresh-2")
    other._refresh_token = "refresh-2b"
    gog_service.persist_refresh_token(db_session, test_user, other)
    db_session.expire_all()
    assert db_session.get(User, test_user.id).gog_refresh_token == "refresh-2b"

    # A second persist of the same rotation is a no-op, not a second write.
    gog_service.persist_refresh_token(db_session, test_user, other)
    db_session.expire_all()
    assert db_session.get(User, test_user.id).gog_refresh_token == "refresh-2b"


def test_epic_save_is_compare_and_swap(db_session, test_user):
    """Same compare-and-swap rule for Epic's save_rotated_token."""
    test_user.epic_refresh_token = "refresh-1"
    db_session.commit()
    client = EpicClient(refresh_token="refresh-1")
    client._refresh_token = "refresh-1b"  # as if it had refreshed

    test_user.epic_refresh_token = "refresh-2"
    db_session.commit()
    epic_service.save_rotated_token(db_session, test_user, client)
    db_session.expire_all()
    assert db_session.get(User, test_user.id).epic_refresh_token == "refresh-2"

    other = EpicClient(refresh_token="refresh-2")
    other._refresh_token = "refresh-2b"
    epic_service.save_rotated_token(db_session, test_user, other)
    db_session.expire_all()
    assert db_session.get(User, test_user.id).epic_refresh_token == "refresh-2b"


@respx.mock
async def test_gog_lock_does_not_block_epic(db_session, test_user):
    """One lock per provider: a held GOG lock must not stall an Epic refresh."""
    user_id = test_user.id
    test_user.epic_refresh_token = "refresh-1"
    db_session.commit()
    state = {"live": "refresh-1", "presented": [], "rotations": 0}
    respx.post(EPIC_OAUTH_URL).mock(side_effect=_rotating_token_handler(state))
    respx.get(EPIC_LIBRARY_URL).mock(return_value=httpx.Response(200, json={"records": [], "responseMetadata": {}}))

    acquired = asyncio.Event()

    async def _hold_gog():
        async with token_refresh.gog_refresh_lock():
            acquired.set()
            await asyncio.sleep(0.5)

    async def _epic_call():
        session = Session(bind=db_session.bind)
        try:
            user = session.get(User, user_id)
            async with epic_service.locked_client(session, user) as client:
                return await client.get_owned_games()
        finally:
            session.close()

    hold = asyncio.create_task(_hold_gog())
    await acquired.wait()  # the GOG lock is definitely held now
    games = await asyncio.wait_for(_epic_call(), timeout=0.25)
    assert games == []
    await hold
