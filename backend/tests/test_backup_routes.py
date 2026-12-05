import io
import json
import time
from pathlib import Path

from app.models.catalog import Game, GameCategory
from app.models.hardware import (
    Accessory,
    AccessoryAccessoryLink,
    AccessoryDeviceLink,
    AccessoryNote,
    AccessoryTag,
    Device,
    DeviceNote,
    DeviceTag,
    Manufacturer,
    UserDevice,
)
from app.models.library import (
    GameProgress,
    GameTag,
    LibraryItem,
    LibraryStatus,
    Note,
    PlayStatus,
    Tag,
)


def _upload_backup(client, payload: dict):
    raw = json.dumps(payload).encode("utf-8")
    return client.post("/api/import/backup", files={"file": ("backup.json", io.BytesIO(raw), "application/json")})


def _wait_for_restore_completion(client, timeout: float = 5.0) -> dict:
    # Restore now runs on a background thread (see app/services/restore_job.py) so the POST
    # returns as soon as the job starts, not once it finishes — tests poll the status
    # endpoint the same way the frontend does.
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        body = client.get("/api/import/backup/status").json()
        if body["status"] != "running":
            return body
        time.sleep(0.02)
    raise AssertionError("Restore did not finish within the test timeout")


def test_export_backup_requires_auth(client):
    response = client.get("/api/export/backup")

    assert response.status_code == 401


def test_export_backup_contains_every_section(auth_client, db_session, seed_game, seed_platform, seed_region):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id, platform_id=seed_platform.id, region_id=seed_region.id, status=LibraryStatus.OWNED
        )
    )
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, play_status=PlayStatus.PLAYING, rating=8)
    )
    db_session.add(Note(game_id=seed_game.id, body="a note"))
    tag = Tag(name="Backup Test Tag")
    db_session.add(tag)
    db_session.commit()
    db_session.add(GameTag(game_id=seed_game.id, tag_id=tag.id))
    db_session.commit()

    response = auth_client.get("/api/export/backup")

    assert response.status_code == 200
    assert "attachment" in response.headers["content-disposition"]
    # The backup file's internal keys are snake_case by design, not camelCase -
    # see schemas/backup.py's note on why this file format skips the API convention.
    body = response.json()
    assert body["version"] == 3
    assert len(body["games"]) == 1
    assert len(body["library_items"]) == 1
    assert len(body["game_progress"]) == 1
    assert len(body["notes"]) == 1
    assert len(body["tags"]) == 1
    assert len(body["game_tags"]) == 1


def test_export_backup_contains_hardware_sections(auth_client, db_session, seed_device):
    auth_client.post(f"/api/devices/{seed_device.id}/user-devices", json={"status": "owned"})
    auth_client.post(
        "/api/accessories",
        json={
            "manufacturer": "Sony",
            "accessoryType": "Controller",
            "officialName": "DualSense",
            "compatiblePlatforms": ["PlayStation 5"],
        },
    )

    response = auth_client.get("/api/export/backup")

    assert response.status_code == 200
    body = response.json()
    assert len(body["manufacturers"]) >= 1
    assert len(body["hardware"]) == 1
    assert len(body["user_hardware"]) == 1
    assert len(body["accessories"]) == 1
    assert len(body["accessory_compatibility"]) == 1


def test_restore_backup_requires_auth(client):
    response = _upload_backup(client, {"version": 1, "exportedAt": "now", "games": []})

    assert response.status_code == 401


def test_restore_backup_replaces_existing_data(auth_client, db_session, seed_game):
    # seed_game exists before the restore; the backup payload doesn't mention it, so a
    # full-replace restore must make it disappear. Keys are snake_case to match the backup
    # file's internal schema (not the camelCase API convention - see schemas/backup.py).
    snake_payload = {
        "version": 1,
        "exported_at": "2026-01-01T00:00:00+00:00",
        "platforms": [{"id": 50, "name": "Sega Saturn"}],
        "regions": [{"id": 60, "name": "PAL"}],
        "tags": [{"id": 70, "name": "Restored Tag", "color": None}],
        "games": [{"id": 100, "igdb_id": None, "name": "Restored Game", "category": "main_game"}],
        "library_items": [
            {
                "id": 200,
                "game_id": 100,
                "platform_id": 50,
                "region_id": 60,
                "status": "owned",
                "format": None,
                "edition": None,
                "acquired_at": None,
                "notes": None,
            }
        ],
        "game_progress": [
            {
                "id": 300,
                "game_id": 100,
                "platform_id": 50,
                "play_status": "completed",
                "playtime_minutes": 600,
                "rating": 9,
            }
        ],
        "play_sessions": [],
        "notes": [{"id": 400, "game_id": 100, "body": "Restored note"}],
        "game_tags": [{"game_id": 100, "tag_id": 70}],
    }

    seed_game_id = seed_game.id
    response = _upload_backup(auth_client, snake_payload)

    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    body = status_body["result"]
    assert body["restoredGames"] == 1
    assert body["restoredLibraryItems"] == 1
    assert body["safetySnapshotPath"]

    assert db_session.query(Game).filter_by(id=seed_game_id).count() == 0
    restored = db_session.query(Game).filter_by(id=100).one()
    assert restored.name == "Restored Game"
    assert restored.category == GameCategory.MAIN_GAME

    library_item = db_session.query(LibraryItem).filter_by(id=200).one()
    assert library_item.platform.name == "Sega Saturn"
    assert library_item.region.name == "PAL"

    progress = db_session.query(GameProgress).filter_by(game_id=100).one()
    assert progress.play_status == PlayStatus.COMPLETED
    assert progress.rating == 9

    note = db_session.query(Note).filter_by(id=400).one()
    assert note.body == "Restored note"

    tag = db_session.query(Tag).filter_by(id=70).one()
    assert tag.name == "Restored Tag"
    assert db_session.query(GameTag).filter_by(game_id=100, tag_id=70).count() == 1

    Path(body["safetySnapshotPath"]).unlink()


def test_restore_backup_skips_progress_rows_from_a_pre_platform_scoped_backup(auth_client, db_session):
    # A backup taken before per-platform Progress has no platform_id to assign a row to —
    # restore drops those rows rather than crashing on the new NOT NULL column.
    snake_payload = {
        "version": 1,
        "exported_at": "2026-01-01T00:00:00+00:00",
        "games": [{"id": 100, "igdb_id": None, "name": "Old Backup Game", "category": "main_game"}],
        "game_progress": [{"id": 300, "game_id": 100, "play_status": "completed", "playtime_minutes": 600}],
        "play_sessions": [{"id": 500, "game_id": 100, "started_at": "2026-01-01T00:00:00+00:00"}],
    }

    response = _upload_backup(auth_client, snake_payload)

    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"

    assert db_session.query(Game).filter_by(id=100).count() == 1
    assert db_session.query(GameProgress).filter_by(game_id=100).count() == 0

    Path(status_body["result"]["safetySnapshotPath"]).unlink()


def test_restore_backup_restores_hardware_sections(auth_client, db_session):
    payload = {
        "version": 1,
        "exported_at": "2026-01-01T00:00:00+00:00",
        "manufacturers": [{"id": 10, "name": "Sony"}],
        "hardware_platforms": [{"id": 20, "name": "PlayStation 5"}],
        "hardware_types": [{"id": 30, "name": "Console"}],
        "hardware": [
            {
                "id": 40,
                "uuid": "11111111-1111-1111-1111-111111111111",
                "manufacturer_id": 10,
                "hardware_platform_id": 20,
                "hardware_type_id": 30,
                "official_name": "Sony PlayStation 5",
            }
        ],
        "user_hardware": [{"id": 60, "hardware_id": 40, "status": "owned"}],
    }

    response = _upload_backup(auth_client, payload)

    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"

    manufacturer = db_session.query(Manufacturer).filter_by(id=10).one()
    assert manufacturer.name == "Sony"
    device = db_session.query(Device).filter_by(id=40).one()
    assert device.official_name == "Sony PlayStation 5"
    user_device = db_session.query(UserDevice).filter_by(id=60).one()
    assert user_device.status.value == "owned"

    Path(status_body["result"]["safetySnapshotPath"]).unlink()


def test_restore_backup_writes_a_safety_snapshot_of_prior_data(auth_client, seed_game):
    # Captured before the restore, same as seed_game_id in the test above: the background
    # job (see app/services/restore_job.py) opens its own session, separate from
    # db_session/seed_game's — once that session deletes and commits the row, seed_game's
    # still-expired ORM attributes would try (and fail) to reload from a row that's gone.
    seed_game_name = seed_game.name

    response = _upload_backup(
        auth_client,
        {"version": 1, "exported_at": "now", "games": [], "library_items": []},
    )

    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    snapshot_path = status_body["result"]["safetySnapshotPath"]

    snapshot = json.loads(Path(snapshot_path).read_text(encoding="utf-8"))
    assert any(g["name"] == seed_game_name for g in snapshot["games"])

    Path(snapshot_path).unlink()


def test_restore_backup_rejects_malformed_file(auth_client):
    response = auth_client.post(
        "/api/import/backup",
        files={"file": ("backup.json", io.BytesIO(b"not json"), "application/json")},
    )

    assert response.status_code == 400


def test_restore_backup_rejects_missing_required_fields(auth_client):
    response = _upload_backup(auth_client, {"games": []})

    assert response.status_code == 400


def test_restore_status_requires_auth(client):
    response = client.get("/api/import/backup/status")

    assert response.status_code == 401


def test_restore_status_defaults_to_idle(auth_client):
    response = auth_client.get("/api/import/backup/status")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "idle"
    assert body["result"] is None
    assert body["error"] is None


def test_acknowledge_restore_status_requires_auth(client):
    response = client.post("/api/import/backup/status/acknowledge")

    assert response.status_code == 401


def test_acknowledge_restore_status_resets_a_completed_job(auth_client):
    response = _upload_backup(auth_client, {"version": 1, "exported_at": "now", "games": []})
    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    ack_response = auth_client.post("/api/import/backup/status/acknowledge")
    assert ack_response.status_code == 204

    assert auth_client.get("/api/import/backup/status").json()["status"] == "idle"


def test_restore_backup_restores_custom_game_media(auth_client, db_session):
    from app.models.catalog import Artwork, GameVideo, Screenshot

    payload = {
        "version": 3,
        "exported_at": "2026-01-01T00:00:00+00:00",
        "platforms": [],
        "regions": [],
        "tags": [],
        "games": [
            {
                "id": 100,
                "igdb_id": None,
                "name": "Restored Homebrew",
                "category": "main_game",
                "screenshot_urls": ["/uploads/game-media/shot.jpg"],
                "artwork_urls": ["/uploads/game-media/art.jpg"],
                "videos": [{"name": "Trailer", "video_id": "dQw4w9WgXcQ"}],
            }
        ],
        "library_items": [],
        "game_progress": [],
        "play_sessions": [],
        "notes": [],
        "game_tags": [],
    }
    response = _upload_backup(auth_client, payload)

    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    assert [s.url for s in db_session.query(Screenshot).filter_by(game_id=100)] == ["/uploads/game-media/shot.jpg"]
    assert [a.url for a in db_session.query(Artwork).filter_by(game_id=100)] == ["/uploads/game-media/art.jpg"]
    videos = db_session.query(GameVideo).filter_by(game_id=100).all()
    assert [(v.name, v.video_id) for v in videos] == [("Trailer", "dQw4w9WgXcQ")]


def test_backup_round_trips_hide_flag_edition_and_auto_discovered(auth_client, db_session, seed_game):
    # A hidden, auto-discovered game with manual edition text must come back exactly
    # as it was — a restore used to drop all three (see BackupGame), silently
    # re-exposing hidden games on public share pages and losing edition text.
    seed_game.hide_from_public = True
    seed_game.edition = "Game of the Year Edition"
    seed_game.auto_discovered = True
    db_session.commit()

    payload = json.loads(auth_client.get("/api/export/backup").content)
    assert payload["version"] == 3
    exported = payload["games"][0]
    assert exported["hide_from_public"] is True
    assert exported["edition"] == "Game of the Year Edition"
    assert exported["auto_discovered"] is True

    response = _upload_backup(auth_client, payload)
    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    restored = db_session.query(Game).filter_by(id=seed_game.id).one()
    assert restored.hide_from_public is True
    assert restored.edition == "Game of the Year Edition"
    assert restored.auto_discovered is True


def test_backup_without_the_new_game_fields_restores_with_defaults(auth_client, db_session, seed_game):
    # A backup taken before hide_from_public/edition/auto_discovered were in the
    # format has no such keys — restore must still work, with the model defaults
    # (visible, no edition, not auto-discovered), not a validation error.
    payload = json.loads(auth_client.get("/api/export/backup").content)
    for game in payload["games"]:
        for key in ("hide_from_public", "edition", "auto_discovered"):
            game.pop(key, None)

    response = _upload_backup(auth_client, payload)
    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    restored = db_session.query(Game).filter_by(id=seed_game.id).one()
    assert restored.hide_from_public is False
    assert restored.edition is None
    assert restored.auto_discovered is False


def test_restore_backup_drops_hardware_notes_tags_and_links(auth_client, db_session, seed_device, seed_accessory):
    # Device/accessory notes, tags and links are NOT in the backup payload, so a
    # full-replace restore used to leave them behind as orphans — a restored device
    # reusing the same id then inherited the old device's notes, tags and links.
    device_id = seed_device.id
    accessory_id = seed_accessory.id
    tag = Tag(name="Hardware Tag")
    db_session.add(tag)
    db_session.commit()
    db_session.add(DeviceNote(device_id=device_id, body="old device note"))
    db_session.add(DeviceTag(device_id=device_id, tag_id=tag.id))
    db_session.add(AccessoryNote(accessory_id=accessory_id, body="old accessory note"))
    db_session.add(AccessoryTag(accessory_id=accessory_id, tag_id=tag.id))
    db_session.add(AccessoryDeviceLink(accessory_id=accessory_id, device_id=device_id))
    second = Accessory(
        manufacturer_id=seed_accessory.manufacturer_id,
        accessory_type_id=seed_accessory.accessory_type_id,
        official_name="Second Controller",
    )
    db_session.add(second)
    db_session.commit()
    db_session.add(AccessoryAccessoryLink(accessory_id=accessory_id, linked_accessory_id=second.id))
    db_session.commit()

    # Real API export/restore round-trip, like the #3 tests above.
    payload = json.loads(auth_client.get("/api/export/backup").content)
    response = _upload_backup(auth_client, payload)
    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    # The device and accessory themselves come back (same ids), but none of their
    # notes, tags or links may survive the wipe to be inherited.
    assert db_session.query(Device).filter_by(id=device_id).count() == 1
    assert db_session.query(Accessory).filter_by(id=accessory_id).count() == 1
    assert db_session.query(DeviceNote).filter_by(device_id=device_id).count() == 0
    assert db_session.query(DeviceTag).filter_by(device_id=device_id).count() == 0
    assert db_session.query(AccessoryNote).filter_by(accessory_id=accessory_id).count() == 0
    assert db_session.query(AccessoryTag).filter_by(accessory_id=accessory_id).count() == 0
    assert db_session.query(AccessoryDeviceLink).filter_by(accessory_id=accessory_id).count() == 0
    assert db_session.query(AccessoryAccessoryLink).filter_by(accessory_id=accessory_id).count() == 0


def test_backup_round_trips_copy_details_and_whereabouts(
    auth_client, db_session, seed_game, seed_platform, seed_device
):
    from datetime import date

    from app.models.library import CaseType, CopyCondition, Whereabouts

    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.OWNED,
            case_type=CaseType.STANDARD_AND_STEELBOOK,
            condition=CopyCondition.LIKE_NEW,
            purchased_from="Humble Bundle",
            product_code="BLES-01234",
            location="Shelf B",
            whereabouts=Whereabouts.LOANED,
            whereabouts_to="Sam",
            whereabouts_date=date(2026, 12, 1),
        )
    )
    db_session.add(
        UserDevice(
            device_id=seed_device.id,
            status=LibraryStatus.OWNED,
            condition=CopyCondition.MINT,
            whereabouts=Whereabouts.SOLD,
            whereabouts_to="CEX",
            whereabouts_date=date(2026, 11, 20),
            sold_price=42.5,
        )
    )
    db_session.commit()

    payload = json.loads(auth_client.get("/api/export/backup").content)
    # The format version is unchanged: the new fields are optional with defaults,
    # the same pattern as the earlier v3 additions.
    assert payload["version"] == 3
    exported_item = payload["library_items"][0]
    assert exported_item["case_type"] == "standard_and_steelbook"
    assert exported_item["condition"] == "like_new"
    assert exported_item["purchased_from"] == "Humble Bundle"
    assert exported_item["product_code"] == "BLES-01234"
    assert exported_item["location"] == "Shelf B"
    assert exported_item["whereabouts"] == "loaned"
    assert exported_item["whereabouts_to"] == "Sam"
    exported_device = payload["user_hardware"][0]
    assert exported_device["condition"] == "mint"
    assert exported_device["whereabouts"] == "sold"
    assert exported_device["sold_price"] == 42.5

    response = _upload_backup(auth_client, payload)
    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    restored_item = db_session.query(LibraryItem).filter_by(game_id=seed_game.id).one()
    assert restored_item.case_type.value == "standard_and_steelbook"
    assert restored_item.condition.value == "like_new"
    assert restored_item.purchased_from == "Humble Bundle"
    assert restored_item.location == "Shelf B"
    assert restored_item.whereabouts.value == "loaned"
    assert restored_item.whereabouts_to == "Sam"
    restored_device = db_session.query(UserDevice).filter_by(device_id=seed_device.id).one()
    assert restored_device.condition.value == "mint"
    assert restored_device.whereabouts.value == "sold"
    assert restored_device.sold_price == 42.5


def test_backup_without_copy_detail_fields_restores_with_defaults(auth_client, db_session, seed_game, seed_device):
    # A backup taken before the copy-detail fields were in the format has none of the
    # new keys, and its hardware rows can still carry the old "new" condition — restore
    # must land on the defaults (standard case, in the collection) and map "new" to Mint.
    db_session.add(UserDevice(device_id=seed_device.id, status=LibraryStatus.OWNED))
    db_session.commit()

    payload = json.loads(auth_client.get("/api/export/backup").content)
    for item in payload["library_items"]:
        for key in ("case_type", "condition", "purchased_from", "product_code", "location",
                    "whereabouts", "whereabouts_to", "whereabouts_date", "sold_price"):
            item.pop(key, None)
    for row in payload["user_hardware"]:
        for key in ("whereabouts", "whereabouts_to", "whereabouts_date", "sold_price"):
            row.pop(key, None)
        row["condition"] = "new"

    response = _upload_backup(auth_client, payload)
    assert response.status_code == 202
    status_body = _wait_for_restore_completion(auth_client)
    assert status_body["status"] == "completed"
    Path(status_body["result"]["safetySnapshotPath"]).unlink()

    restored_device = db_session.query(UserDevice).filter_by(device_id=seed_device.id).one()
    assert restored_device.condition.value == "mint"
    assert restored_device.whereabouts.value == "in_collection"
