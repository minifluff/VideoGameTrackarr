"""Appearance settings route — the game-details hide flags round-trip server-side."""

GAME_DETAILS_FLAGS = [
    "hideGameDetailsAbout",
    "hideGameDetailsTags",
    "hideGameDetailsLibrary",
    "hideGameDetailsPlayers",
    "hideGameDetailsAddons",
    "hideGameDetailsProgress",
    "hideGameDetailsGuides",
    "hideGameDetailsNotes",
]


def test_appearance_defaults_game_details_flags_off(auth_client):
    response = auth_client.get("/api/settings/appearance")

    assert response.status_code == 200
    body = response.json()
    for flag in GAME_DETAILS_FLAGS:
        assert body[flag] is False


def test_appearance_update_game_details_flags_roundtrip(auth_client):
    payload = {flag: True for flag in GAME_DETAILS_FLAGS}

    response = auth_client.put("/api/settings/appearance", json=payload)

    assert response.status_code == 200
    body = response.json()
    for flag in GAME_DETAILS_FLAGS:
        assert body[flag] is True
    persisted = auth_client.get("/api/settings/appearance").json()
    for flag in GAME_DETAILS_FLAGS:
        assert persisted[flag] is True

    # Clearing one flag leaves the others untouched.
    response = auth_client.put(
        "/api/settings/appearance", json={"hideGameDetailsAbout": False}
    )
    body = response.json()
    assert body["hideGameDetailsAbout"] is False
    for flag in GAME_DETAILS_FLAGS:
        if flag != "hideGameDetailsAbout":
            assert body[flag] is True


def test_appearance_partial_update_keeps_game_details_flags(auth_client):
    auth_client.put(
        "/api/settings/appearance",
        json={"hideGameDetailsTags": True, "hideGameDetailsNotes": True},
    )

    response = auth_client.put("/api/settings/appearance", json={"appTitle": "My Library"})

    assert response.json()["appTitle"] == "My Library"
    assert response.json()["hideGameDetailsTags"] is True
    assert response.json()["hideGameDetailsNotes"] is True
    assert response.json()["hideGameDetailsAbout"] is False


def test_appearance_game_details_flags_do_not_touch_menu_flags(auth_client):
    auth_client.put("/api/settings/appearance", json={"hideHardwareMenu": True})

    response = auth_client.put(
        "/api/settings/appearance", json={"hideGameDetailsProgress": True}
    )

    assert response.json()["hideGameDetailsProgress"] is True
    assert response.json()["hideHardwareMenu"] is True
    assert response.json()["hideGameDetailsGuides"] is False
