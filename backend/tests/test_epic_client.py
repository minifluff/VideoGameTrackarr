import httpx
import pytest
import respx

from app.services import epic_client
from app.services.epic_client import (
    EPIC_CATALOG_URL,
    EPIC_CLIENT_ID,
    EPIC_LIBRARY_URL,
    EPIC_LOGIN_URL,
    EPIC_OAUTH_URL,
    EpicAuthError,
    EpicClient,
    EpicNotConnectedError,
)

_TOKENS = {
    "access_token": "access-1",
    "refresh_token": "refresh-2",
    "account_id": "acc-42",
    "displayName": "Jill",
    "expires_in": 7200,
}


@pytest.fixture(autouse=True)
def _no_pacing(monkeypatch):
    monkeypatch.setattr(epic_client, "_CATALOG_PACE_SECONDS", 0)


def test_login_url_redirects_to_the_launcher_client():
    assert EPIC_LOGIN_URL.startswith("https://www.epicgames.com/id/login?redirectUrl=")
    assert EPIC_CLIENT_ID in EPIC_LOGIN_URL
    assert "responseType%3Dcode" in EPIC_LOGIN_URL


@respx.mock
async def test_exchange_code_returns_tokens_and_the_display_name():
    route = respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))

    tokens = await EpicClient.exchange_code("the-code")

    assert (tokens.refresh_token, tokens.account_id, tokens.display_name) == ("refresh-2", "acc-42", "Jill")
    request = route.calls.last.request
    assert request.headers["Authorization"].startswith("Basic ")
    assert b"grant_type=authorization_code" in request.content
    assert b"code=the-code" in request.content


@respx.mock
async def test_exchange_code_turns_a_rejected_code_into_an_auth_error():
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(400, json={"errorCode": "invalid_grant"}))

    with pytest.raises(EpicAuthError):
        await EpicClient.exchange_code("spent")


@respx.mock
async def test_exchange_code_rejects_a_response_without_tokens():
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json={"access_token": "only"}))

    with pytest.raises(EpicAuthError):
        await EpicClient.exchange_code("the-code")


async def test_an_authenticated_call_without_a_refresh_token_is_not_connected():
    async with EpicClient() as client:
        with pytest.raises(EpicNotConnectedError):
            await client.get_owned_games()


@respx.mock
async def test_an_expired_refresh_token_is_an_auth_error():
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(400, json={"errorCode": "invalid_grant"}))

    async with EpicClient(refresh_token="old") as client:
        with pytest.raises(EpicAuthError):
            await client.get_owned_games()


@respx.mock
async def test_owned_games_walks_the_library_and_keeps_only_base_games():
    token_route = respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))
    respx.get(EPIC_LIBRARY_URL).mock(
        side_effect=[
            httpx.Response(
                200,
                json={
                    "records": [
                        {"namespace": "ns1", "catalogItemId": "game", "productId": "prod1"},
                        {"namespace": "ns1", "catalogItemId": "dlc"},
                        {"namespace": "ue", "catalogItemId": "asset"},
                    ],
                    "responseMetadata": {"nextCursor": "page-2"},
                },
            ),
            httpx.Response(200, json={"records": [{"namespace": "ns2", "catalogItemId": "app"}]}),
        ]
    )
    respx.get(EPIC_CATALOG_URL.format(namespace="ns1")).mock(
        return_value=httpx.Response(
            200,
            json={
                "game": {
                    "title": "Control",
                    "categories": [{"path": "games"}, {"path": "applications"}],
                    "keyImages": [
                        {"type": "Thumbnail", "url": "https://cdn.epic.test/thumb.jpg"},
                        {"type": "DieselGameBoxTall", "url": "https://cdn.epic.test/tall.jpg"},
                    ],
                },
                "dlc": {"title": "Control DLC", "categories": [{"path": "games"}], "mainGameItem": {"id": "game"}},
            },
        )
    )
    respx.get(EPIC_CATALOG_URL.format(namespace="ns2")).mock(
        return_value=httpx.Response(200, json={"app": {"title": "Some Tool", "categories": [{"path": "software"}]}})
    )

    async with EpicClient(refresh_token="refresh-1") as client:
        games = await client.get_owned_games()
        assert client.refresh_token == "refresh-2"

    assert [(game.catalog_item_id, game.namespace, game.product_id, game.name) for game in games] == [
        ("game", "ns1", "prod1", "Control")
    ]
    assert games[0].cover_url == "https://cdn.epic.test/tall.jpg"
    assert games[0].lookup_ids() == ["game", "ns1", "prod1"]
    # One refresh for the whole run, not one per request.
    assert token_route.call_count == 1


@respx.mock
async def test_owned_games_carry_platform_tags_from_release_info():
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))
    respx.get(EPIC_LIBRARY_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "records": [
                    {"namespace": "ns1", "catalogItemId": item_id}
                    for item_id in (
                        "win-game",
                        "android-game",
                        "multi-game",
                        "no-info",
                        "empty-info",
                        "bad-info",
                        "weird-info",
                    )
                ]
            },
        )
    )
    respx.get(EPIC_CATALOG_URL.format(namespace="ns1")).mock(
        return_value=httpx.Response(
            200,
            json={
                "win-game": {
                    "title": "Windows Game",
                    "categories": [{"path": "games"}],
                    "releaseInfo": [{"platformTag": "Windows"}],
                },
                "android-game": {
                    "title": "Android Game",
                    "categories": [{"path": "games"}],
                    "releaseInfo": [{"platformTag": "Android"}],
                },
                "multi-game": {
                    "title": "Multi Game",
                    "categories": [{"path": "games"}],
                    "releaseInfo": [{"platformTag": "Windows"}, {"platformTag": "Android"}],
                },
                "no-info": {"title": "No Info", "categories": [{"path": "games"}]},
                "empty-info": {"title": "Empty Info", "categories": [{"path": "games"}], "releaseInfo": []},
                # A string instead of a list must not break the import.
                "bad-info": {"title": "Bad Info", "categories": [{"path": "games"}], "releaseInfo": "Windows"},
                # Non-dict entries, non-string tags and blank tags are skipped; a
                # tag with surrounding whitespace is kept, stripped.
                "weird-info": {
                    "title": "Weird Info",
                    "categories": [{"path": "games"}],
                    "releaseInfo": [{"platformTag": 42}, {"nope": 1}, "junk", {"platformTag": "  iOS  "}],
                },
            },
        )
    )

    async with EpicClient(refresh_token="refresh-1") as client:
        games = await client.get_owned_games()

    assert {game.catalog_item_id: game.platform_tags for game in games} == {
        "win-game": ["Windows"],
        "android-game": ["Android"],
        "multi-game": ["Windows", "Android"],
        "no-info": [],
        "empty-info": [],
        "bad-info": [],
        "weird-info": ["iOS"],
    }


@respx.mock
async def test_a_rejected_library_call_is_an_auth_error():
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))
    respx.get(EPIC_LIBRARY_URL).mock(return_value=httpx.Response(401))

    async with EpicClient(refresh_token="refresh-1") as client:
        with pytest.raises(EpicAuthError):
            await client.get_owned_games()


@respx.mock
async def test_owned_games_surface_catalog_missing_records_by_sandbox_name():
    # The catalog bulk lookup returns nothing for whole games at once (base game
    # and all its DLCs together): those records surface from their own library
    # data, titled by sandboxName and tagged from their platform list, with no
    # cover. A PC record and an Android record for the same game stay two rows.
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))
    respx.get(EPIC_LIBRARY_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "records": [
                    {
                        "namespace": "ns1",
                        "catalogItemId": "ghost-pc",
                        "productId": "prod-ghost",
                        "appName": "1fe19232c0f7476a8e99fd8752e800c2",
                        "platform": ["Windows", "Mac"],
                        "sandboxName": "Mutazione",
                        "recordType": "APPLICATION",
                        "dependencies": [],
                    },
                    {
                        "namespace": "ns1",
                        "catalogItemId": "ghost-android",
                        "productId": "prod-ghost",
                        "appName": "1ff90e24a1184cdc85db9a07cc18f1aa",
                        "platform": ["Android"],
                        "sandboxName": "Mutazione",
                        "recordType": "APPLICATION",
                        "dependencies": [],
                    },
                    # "Win32" is the same Windows release as "Windows".
                    {
                        "namespace": "ns1",
                        "catalogItemId": "ghost-win32",
                        "productId": "prod-win32",
                        "appName": "hash-win32",
                        "platform": ["Win32", "Windows"],
                        "sandboxName": "Figment",
                        "recordType": "APPLICATION",
                        "dependencies": [],
                    },
                ]
            },
        )
    )
    respx.get(EPIC_CATALOG_URL.format(namespace="ns1")).mock(return_value=httpx.Response(200, json={}))

    async with EpicClient(refresh_token="refresh-1") as client:
        games = await client.get_owned_games()

    assert [
        (game.catalog_item_id, game.namespace, game.product_id, game.name, game.cover_url, game.platform_tags)
        for game in games
    ] == [
        ("ghost-pc", "ns1", "prod-ghost", "Mutazione", None, ["Mac", "Windows"]),
        ("ghost-android", "ns1", "prod-ghost", "Mutazione", None, ["Android"]),
        ("ghost-win32", "ns1", "prod-win32", "Figment", None, ["Windows"]),
    ]


@respx.mock
async def test_owned_games_collapse_missing_records_for_one_game_to_a_single_row():
    # A base game and its DLCs share a sandboxName and platform set, so they
    # become one row — the record with the shortest appName wins, which picks
    # the base game ("Kinglet") over its DLCs.
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))
    respx.get(EPIC_LIBRARY_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "records": [
                    {
                        "namespace": "ns1",
                        "catalogItemId": item_id,
                        "productId": "prod-civ",
                        "appName": app_name,
                        "platform": ["Windows"],
                        "sandboxName": "Sid Meier's Civilization VI",
                        "recordType": "APPLICATION",
                        "dependencies": [],
                    }
                    for item_id, app_name in (
                        ("civ-gathering-storm", "KingletGatheringStorm"),
                        ("civ-base", "Kinglet"),
                        ("civ-aztec", "KingletAztec"),
                    )
                ]
            },
        )
    )
    respx.get(EPIC_CATALOG_URL.format(namespace="ns1")).mock(return_value=httpx.Response(200, json={}))

    async with EpicClient(refresh_token="refresh-1") as client:
        games = await client.get_owned_games()

    assert len(games) == 1
    assert (games[0].catalog_item_id, games[0].name, games[0].product_id, games[0].platform_tags) == (
        "civ-base",
        "Sid Meier's Civilization VI",
        "prod-civ",
        ["Windows"],
    )


@respx.mock
async def test_owned_games_skip_catalog_missing_records_without_a_title():
    # The generic "Live" sandbox and records with no sandboxName carry no game
    # title, so they never become rows.
    respx.post(EPIC_OAUTH_URL).mock(return_value=httpx.Response(200, json=_TOKENS))
    respx.get(EPIC_LIBRARY_URL).mock(
        return_value=httpx.Response(
            200,
            json={
                "records": [
                    {
                        "namespace": "ns1",
                        "catalogItemId": "live-1",
                        "appName": "hash-live",
                        "platform": ["Windows"],
                        "sandboxName": "Live",
                        "recordType": "APPLICATION",
                    },
                    {
                        "namespace": "ns1",
                        "catalogItemId": "blank-1",
                        "appName": "hash-blank",
                        "platform": ["Windows"],
                        "sandboxName": "  ",
                        "recordType": "APPLICATION",
                    },
                    {
                        "namespace": "ns1",
                        "catalogItemId": "untitled-1",
                        "appName": "hash-untitled",
                        "platform": ["Windows"],
                        "recordType": "APPLICATION",
                    },
                ]
            },
        )
    )
    respx.get(EPIC_CATALOG_URL.format(namespace="ns1")).mock(return_value=httpx.Response(200, json={}))

    async with EpicClient(refresh_token="refresh-1") as client:
        games = await client.get_owned_games()

    assert games == []
