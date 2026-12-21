import json
import os
import shutil
import tempfile
import zipfile
from datetime import UTC, date, datetime
from pathlib import Path

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.core.config import BACKEND_DIR
from app.models.catalog import (
    Artwork,
    Game,
    GameAlternativeName,
    GameCategory,
    GameCollection,
    GameCompany,
    GameFranchise,
    GameGenre,
    GamePlatform,
    GameVideo,
    Platform,
    Region,
    ReleaseDate,
    Screenshot,
)
from app.models.epic import EpicLibraryEntry
from app.models.hardware import (
    Accessory,
    AccessoryAccessoryLink,
    AccessoryCompatibility,
    AccessoryDeviceLink,
    AccessoryNote,
    AccessoryTag,
    AccessoryType,
    Color,
    Device,
    DeviceNote,
    DeviceTag,
    DeviceType,
    HardwarePlatform,
    Manufacturer,
    StorageVariant,
    UserAccessory,
    UserDevice,
)
from app.models.library import (
    BiosFile,
    CaseType,
    CopyCondition,
    GameGuide,
    GameProgress,
    GameTag,
    GuideFormat,
    GuideKind,
    GuideSource,
    LibraryItem,
    LibraryStatus,
    MediaFormat,
    Note,
    PlaySession,
    PlayStatus,
    RatingBoard,
    RomFile,
    RomSaveState,
    Tag,
    Whereabouts,
)
from app.models.toys_to_life import ToysToLifeCopy, ToysToLifeItem, ToysToLifeNote, ToysToLifeTag
from app.schemas.backup import (
    BACKUP_FORMAT_VERSION,
    BackupAccessory,
    BackupAccessoryCompatibility,
    BackupAccessoryType,
    BackupBiosFile,
    BackupColor,
    BackupGame,
    BackupGameProgress,
    BackupGameTag,
    BackupGameVideo,
    BackupGuide,
    BackupHardware,
    BackupHardwarePlatform,
    BackupHardwareType,
    BackupIncludedFiles,
    BackupLibraryItem,
    BackupManufacturer,
    BackupNote,
    BackupPayload,
    BackupPlatform,
    BackupPlaySession,
    BackupRegion,
    BackupRestoreResult,
    BackupRomFile,
    BackupRomSaveState,
    BackupStorageVariant,
    BackupTag,
    BackupToysToLifeCopy,
    BackupToysToLifeItem,
    BackupUserAccessory,
    BackupUserHardware,
)
from app.services import guide_service, rom_service, toys_to_life_adoption, upload_service

BACKUPS_DIR = BACKEND_DIR / "db" / "backups"


def _custom_game_media(db: Session) -> dict[int, tuple[list[str], list[str], list[BackupGameVideo]]]:
    """Custom games' screenshots, artwork and videos by game id, each in display order — one
    query per kind rather than one per game."""
    media: dict[int, tuple[list[str], list[str], list[BackupGameVideo]]] = {}
    custom = select(Game.id).where(Game.igdb_id.is_(None))
    for game_id, url in db.execute(
        select(Screenshot.game_id, Screenshot.url).where(Screenshot.game_id.in_(custom)).order_by(Screenshot.id)
    ):
        media.setdefault(game_id, ([], [], []))[0].append(url)
    for game_id, url in db.execute(
        select(Artwork.game_id, Artwork.url).where(Artwork.game_id.in_(custom)).order_by(Artwork.id)
    ):
        media.setdefault(game_id, ([], [], []))[1].append(url)
    for game_id, name, video_id in db.execute(
        select(GameVideo.game_id, GameVideo.name, GameVideo.video_id)
        .where(GameVideo.game_id.in_(custom))
        .order_by(GameVideo.id)
    ):
        media.setdefault(game_id, ([], [], []))[2].append(BackupGameVideo(name=name, video_id=video_id))
    return media


def build_backup_payload(db: Session, *, roms: bool = False, bios: bool = False) -> BackupPayload:
    """Everything a restore needs. `roms` / `bios` add the rows describing those files, for a
    .zip that carries the files themselves (see export_full_backup_zip). Guide rows are
    always in the payload — their files are the part the flags gate — and custom-game
    media URLs are always in the game rows (their files are the images flag)."""
    custom_media = _custom_game_media(db)
    no_media: tuple[list[str], list[str], list[BackupGameVideo]] = ([], [], [])
    payload = BackupPayload(
        version=BACKUP_FORMAT_VERSION,
        exported_at=datetime.now(UTC).isoformat(),
        platforms=[
            BackupPlatform(
                id=p.id, igdb_id=p.igdb_id, name=p.name, slug=p.slug, abbreviation=p.abbreviation, logo_url=p.logo_url
            )
            for p in db.scalars(select(Platform))
        ],
        regions=[BackupRegion(id=r.id, name=r.name) for r in db.scalars(select(Region))],
        tags=[BackupTag(id=t.id, name=t.name, color=t.color) for t in db.scalars(select(Tag))],
        games=[
            BackupGame(
                id=g.id,
                igdb_id=g.igdb_id,
                name=g.name,
                slug=g.slug,
                summary=g.summary,
                storyline=g.storyline,
                igdb_url=g.igdb_url,
                first_release_date=g.first_release_date,
                cover_url=g.cover_url,
                category=g.category.value if g.category else None,
                igdb_category_id=g.igdb_category_id,
                parent_game_id=g.parent_game_id,
                screenshot_urls=custom_media.get(g.id, no_media)[0],
                artwork_urls=custom_media.get(g.id, no_media)[1],
                videos=custom_media.get(g.id, no_media)[2],
                local_players_override=g.local_players_override,
                hide_from_public=g.hide_from_public,
                edition=g.edition,
                auto_discovered=g.auto_discovered,
            )
            for g in db.scalars(select(Game))
        ],
        library_items=[
            BackupLibraryItem(
                id=li.id,
                game_id=li.game_id,
                platform_id=li.platform_id,
                region_id=li.region_id,
                status=li.status.value,
                format=li.format.value if li.format else None,
                digital_storefront=li.digital_storefront,
                rating_board=li.rating_board.value if li.rating_board else None,
                edition=li.edition,
                acquired_at=li.acquired_at.isoformat() if li.acquired_at else None,
                notes=li.notes,
                case_type=li.case_type.value,
                condition=li.condition.value if li.condition else None,
                whereabouts=li.whereabouts.value,
                whereabouts_to=li.whereabouts_to,
                whereabouts_date=li.whereabouts_date.isoformat() if li.whereabouts_date else None,
                sold_price=li.sold_price,
                purchased_from=li.purchased_from,
                product_code=li.product_code,
                location=li.location,
            )
            for li in db.scalars(select(LibraryItem))
        ],
        game_progress=[
            BackupGameProgress(
                id=gp.id,
                game_id=gp.game_id,
                platform_id=gp.platform_id,
                play_status=gp.play_status.value,
                playtime_minutes=gp.playtime_minutes,
                rating=gp.rating,
                review=gp.review,
                started_at=gp.started_at.isoformat() if gp.started_at else None,
                completed_at=gp.completed_at.isoformat() if gp.completed_at else None,
                last_played_at=gp.last_played_at.isoformat() if gp.last_played_at else None,
            )
            for gp in db.scalars(select(GameProgress))
        ],
        play_sessions=[
            BackupPlaySession(
                id=ps.id,
                game_id=ps.game_id,
                platform_id=ps.platform_id,
                started_at=ps.started_at.isoformat(),
                ended_at=ps.ended_at.isoformat() if ps.ended_at else None,
                duration_minutes=ps.duration_minutes,
                counted_minutes=ps.counted_minutes,
                played_on=ps.played_on.isoformat() if ps.played_on else None,
                notes=ps.notes,
            )
            for ps in db.scalars(select(PlaySession))
        ],
        notes=[BackupNote(id=n.id, game_id=n.game_id, body=n.body) for n in db.scalars(select(Note))],
        game_tags=[BackupGameTag(game_id=gt.game_id, tag_id=gt.tag_id) for gt in db.scalars(select(GameTag))],
        toys_to_life=_toys_to_life_rows(db),
        # Guides & Cheats entries — links and files alike (the files themselves only travel
        # in a full-backup .zip, under files/guides/, like ROMs).
        guides=[
            BackupGuide(
                id=g.id,
                game_id=g.game_id,
                name=g.name,
                kind=g.kind.value,
                platform_id=g.platform_id,
                source=g.source.value,
                url=g.url,
                original_filename=g.original_filename,
                stored_filename=g.stored_filename,
                media_format=g.media_format.value if g.media_format else None,
                size_bytes=g.size_bytes,
            )
            for g in db.scalars(select(GameGuide))
        ],
        manufacturers=[BackupManufacturer(id=m.id, name=m.name) for m in db.scalars(select(Manufacturer))],
        hardware_platforms=[BackupHardwarePlatform(id=p.id, name=p.name) for p in db.scalars(select(HardwarePlatform))],
        hardware_types=[BackupHardwareType(id=t.id, name=t.name) for t in db.scalars(select(DeviceType))],
        accessory_types=[BackupAccessoryType(id=t.id, name=t.name) for t in db.scalars(select(AccessoryType))],
        storage_variants=[BackupStorageVariant(id=s.id, name=s.name) for s in db.scalars(select(StorageVariant))],
        colors=[BackupColor(id=c.id, name=c.name) for c in db.scalars(select(Color))],
        # BackupHardware/BackupUserHardware are the frozen on-disk backup schema names/
        # fields — intentionally not renamed even though the ORM class feeding them
        # (Device/UserDevice) now is. See module docstring note.
        hardware=[
            BackupHardware(
                id=d.id,
                uuid=d.uuid,
                manufacturer_id=d.manufacturer_id,
                hardware_platform_id=d.hardware_platform_id,
                hardware_type_id=d.device_type_id,
                official_name=d.official_name,
                model=d.model,
                revision=d.revision,
                storage_variant_id=d.storage_variant_id,
                color_id=d.color_id,
                external_source=d.external_source,
                external_id=d.external_id,
            )
            for d in db.scalars(select(Device))
        ],
        accessories=[
            BackupAccessory(
                id=a.id,
                uuid=a.uuid,
                manufacturer_id=a.manufacturer_id,
                accessory_type_id=a.accessory_type_id,
                official_name=a.official_name,
                model=a.model,
                release_date=a.release_date,
                color_id=a.color_id,
                image_url=a.image_url,
                external_source=a.external_source,
                external_id=a.external_id,
            )
            for a in db.scalars(select(Accessory))
        ],
        accessory_compatibility=[
            BackupAccessoryCompatibility(accessory_id=c.accessory_id, hardware_platform_id=c.hardware_platform_id)
            for c in db.scalars(select(AccessoryCompatibility))
        ],
        user_hardware=[
            BackupUserHardware(
                id=ud.id,
                hardware_id=ud.device_id,
                status=ud.status.value,
                condition=ud.condition.value if ud.condition else None,
                purchase_price=ud.purchase_price,
                serial_number=ud.serial_number,
                notes=ud.notes,
                whereabouts=ud.whereabouts.value,
                whereabouts_to=ud.whereabouts_to,
                whereabouts_date=ud.whereabouts_date.isoformat() if ud.whereabouts_date else None,
                sold_price=ud.sold_price,
            )
            for ud in db.scalars(select(UserDevice))
        ],
        user_accessories=[
            BackupUserAccessory(
                id=ua.id,
                accessory_id=ua.accessory_id,
                status=ua.status.value,
                condition=ua.condition.value if ua.condition else None,
                purchase_price=ua.purchase_price,
                serial_number=ua.serial_number,
                notes=ua.notes,
                whereabouts=ua.whereabouts.value,
                whereabouts_to=ua.whereabouts_to,
                whereabouts_date=ua.whereabouts_date.isoformat() if ua.whereabouts_date else None,
                sold_price=ua.sold_price,
            )
            for ua in db.scalars(select(UserAccessory))
        ],
    )
    if roms:
        payload.rom_files = [
            BackupRomFile(
                id=r.id,
                library_item_id=r.library_item_id,
                label=r.label,
                original_filename=r.original_filename,
                stored_filename=r.stored_filename,
                size_bytes=r.size_bytes,
                extension=r.extension,
                is_archive=r.is_archive,
                sram_stored_filename=r.sram_stored_filename,
                sram_size_bytes=r.sram_size_bytes,
                sram_updated_at=r.sram_updated_at.isoformat() if r.sram_updated_at else None,
            )
            for r in db.scalars(select(RomFile))
        ]
        payload.rom_save_states = [
            BackupRomSaveState(
                id=s.id,
                rom_file_id=s.rom_file_id,
                stored_filename=s.stored_filename,
                screenshot_filename=s.screenshot_filename,
                screenshot_media_type=s.screenshot_media_type,
                size_bytes=s.size_bytes,
                created_at=s.created_at.isoformat() if s.created_at else None,
            )
            for s in db.scalars(select(RomSaveState))
        ]
    if bios:
        payload.bios_files = [
            BackupBiosFile(
                id=b.id, system=b.system, filename=b.filename, stored_filename=b.stored_filename,
                size_bytes=b.size_bytes, md5=b.md5,
            )
            for b in db.scalars(select(BiosFile))
        ]
    return payload


def export_backup_json(db: Session) -> str:
    return build_backup_payload(db).model_dump_json(indent=2)


FULL_BACKUP_JSON_NAME = "backup.json"
FULL_BACKUP_FILES_PREFIX = "files/"
FULL_BACKUP_GUIDES_PREFIX = "files/guides/"
FULL_BACKUP_IMAGES_PREFIX = FULL_BACKUP_FILES_PREFIX + "images/"

# (URL prefix, zip folder, folder on disk) for every uploaded image a backup can carry:
# custom game covers, screenshots and artwork, and accessory photos. IGDB images and
# hardware reference photos are addresses elsewhere, not files here, so they're never
# in this list. Spine images aren't in the backup payload at all (see BackupGame).
_IMAGE_FOLDERS = (
    (upload_service.COVERS_URL_PREFIX, "covers", upload_service.COVERS_DIR),
    (upload_service.ACCESSORY_IMAGES_URL_PREFIX, "accessory-images", upload_service.ACCESSORY_IMAGES_DIR),
    (upload_service.GAME_MEDIA_URL_PREFIX, "game-media", upload_service.GAME_MEDIA_DIR),
)


def _plain_name(name: str) -> str:
    """The flat name of a guides-file zip entry, with any directory bits stripped so a crafted
    entry can't write outside the guides folder."""
    return name.replace("\\", "/").rsplit("/", 1)[-1]


def _guide_file_names(payload: BackupPayload) -> list[str]:
    """Stored names of the payload's guide files — plain file names only (a hand-edited
    backup's anything-else is never followed). Rendered copies are never archived: a restore
    rebuilds them from the originals."""
    return [
        g.stored_filename
        for g in payload.guides
        if g.source == "file" and g.stored_filename and _plain_name(g.stored_filename)
    ]


def _rom_file_paths(payload: BackupPayload) -> list[str]:
    paths: list[str] = []
    for rom in payload.rom_files:
        paths.append(rom.stored_filename)
        if rom.sram_stored_filename:
            paths.append(rom.sram_stored_filename)
    for state in payload.rom_save_states:
        paths.append(state.stored_filename)
        if state.screenshot_filename:
            paths.append(state.screenshot_filename)
    return paths


def _bios_file_paths(payload: BackupPayload) -> list[str]:
    return [b.stored_filename for b in payload.bios_files]


def _uploaded_images(payload: BackupPayload) -> list[tuple[str, Path]]:
    """(zip member, file on disk) for every uploaded image the backup's rows point at:
    custom game covers, screenshots and artwork, and accessory photos. IGDB images and
    hardware reference photos are addresses elsewhere, not files here, so they're never
    in this list. A name that isn't a plain file name (a hand-edited backup) is skipped
    rather than followed."""
    urls = [
        *(g.cover_url for g in payload.games),
        *(url for g in payload.games for url in (*g.screenshot_urls, *g.artwork_urls)),
        *(a.image_url for a in payload.accessories),
    ]
    images: dict[str, Path] = {}
    for url in urls:
        for prefix, folder, directory in _IMAGE_FOLDERS:
            if url and url.startswith(prefix):
                name = url.removeprefix(prefix)
                if name and Path(name).name == name and name not in (".", ".."):
                    images[f"{FULL_BACKUP_IMAGES_PREFIX}{folder}/{name}"] = directory / name
    return list(images.items())


def export_full_backup_zip(
    db: Session, *, roms: bool = True, bios: bool = True, images: bool = False, guides: bool = True
) -> Path:
    """A .zip backup: backup.json plus the files picked — ROMs (with their save states,
    screenshots and in-game saves) and BIOS files under files/<stored path>, uploaded
    images under files/images/<folder>/<name>, guide files under files/guides/. Written
    to a temp file (the caller streams it out and deletes it) so memory stays flat
    however many GB of ROMs there are. ROM data is stored, not re-compressed — it's
    mostly already compressed, and deflating GBs is slow.

    The defaults are what the existing callers already got (the scheduled SMB export,
    GET ?full=true): ROMs, BIOS files and guide files, but not images — images were
    never in a fork .zip before, so including them by default would silently grow
    every scheduled backup.

    Only files named in the backup payload are ever archived — nothing is swept from
    disk. That is what keeps installer files out of backups by design: the
    multi-GB installers under uploads/gog-installers and uploads/uploaded-installers
    are never part of the payload, so no backup (manual, scheduled SMB export, or
    safety snapshot) ever includes them.
    See test_full_backup.test_full_backup_excludes_gog_installer_downloads. Guides &
    Cheats files follow the same rule in the other direction: guide files on disk are
    archived under files/guides/ (see _guide_file_names), so a full backup carries them.
    """
    payload = build_backup_payload(db, roms=roms, bios=bios)
    payload.included_files = BackupIncludedFiles(roms=roms, bios=bios, images=images, guides=guides)
    handle, name = tempfile.mkstemp(prefix="vgt-full-backup-", suffix=".zip")
    os.close(handle)
    path = Path(name)
    try:
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as archive:
            archive.writestr(
                FULL_BACKUP_JSON_NAME, payload.model_dump_json(indent=2), compress_type=zipfile.ZIP_DEFLATED
            )
            for relative in _rom_file_paths(payload) + _bios_file_paths(payload):
                source = rom_service.rom_dir_path(relative)
                if source.is_file():
                    archive.write(source, FULL_BACKUP_FILES_PREFIX + relative)
            if images:
                for member, source in _uploaded_images(payload):
                    if source.is_file():
                        archive.write(source, member)
            if guides:
                for name in _guide_file_names(payload):
                    source = guide_service.file_path(name)
                    if source.is_file():
                        archive.write(source, FULL_BACKUP_GUIDES_PREFIX + name)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return path


def read_full_backup_zip(path: Path) -> BackupPayload:
    """Parses a full-backup .zip's backup.json (raising ValueError for anything that isn't
    one), leaving the files where they are until restore_backup extracts them."""
    try:
        with zipfile.ZipFile(path) as archive:
            if FULL_BACKUP_JSON_NAME not in archive.namelist():
                raise ValueError("the zip has no backup.json")
            raw = archive.read(FULL_BACKUP_JSON_NAME).decode("utf-8")
    except zipfile.BadZipFile as exc:
        raise ValueError("not a valid zip file") from exc
    return parse_backup_payload(raw)


def _write_safety_snapshot(db: Session) -> Path:
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    path = BACKUPS_DIR / f"pre-restore-{timestamp}.json"
    path.write_text(export_backup_json(db), encoding="utf-8")
    return path


def _toys_to_life_rows(db: Session) -> list[BackupToysToLifeItem]:
    """Only packs that carry some of your own state — the rest is reference data."""
    notes: dict[int, list[str]] = {}
    for note in db.scalars(select(ToysToLifeNote).order_by(ToysToLifeNote.created_at, ToysToLifeNote.id)):
        notes.setdefault(note.item_id, []).append(note.body)
    tag_ids: dict[int, list[int]] = {}
    for link in db.scalars(select(ToysToLifeTag)):
        tag_ids.setdefault(link.item_id, []).append(link.tag_id)
    copies: dict[int, list[BackupToysToLifeCopy]] = {}
    for copy in db.scalars(select(ToysToLifeCopy).order_by(ToysToLifeCopy.id)):
        copies.setdefault(copy.item_id, []).append(
            BackupToysToLifeCopy(status=copy.status.value, price=copy.price, notes=copy.notes)
        )
    rows = []
    for item in db.scalars(select(ToysToLifeItem).order_by(ToysToLifeItem.line, ToysToLifeItem.set_number)):
        if item.id in copies or item.id in notes or item.id in tag_ids or item.user_rating is not None:
            rows.append(
                BackupToysToLifeItem(
                    line=item.line,
                    set_number=item.set_number,
                    copies=copies.get(item.id, []),
                    rating=item.user_rating,
                    notes=notes.get(item.id, []),
                    tag_ids=sorted(tag_ids.get(item.id, [])),
                )
            )
    return rows


def _restore_toys_to_life(db: Session, rows: list[BackupToysToLifeItem]) -> None:
    """Re-applies your state to the packs by (line, set_number). A pack this install doesn't
    have (a line added after the backup was made) is skipped, as is a tag the backup lacks."""
    items = {(item.line, item.set_number): item.id for item in db.scalars(select(ToysToLifeItem))}
    tag_ids = set(db.scalars(select(Tag.id)))
    for row in rows:
        item_id = items.get((row.line, row.set_number))
        if item_id is None:
            continue
        db.add_all(
            ToysToLifeCopy(item_id=item_id, status=LibraryStatus(copy.status), price=copy.price, notes=copy.notes)
            for copy in row.copies
        )
        if row.rating is not None:
            db.execute(update(ToysToLifeItem).where(ToysToLifeItem.id == item_id).values(user_rating=row.rating))
        for body in row.notes:
            db.add(ToysToLifeNote(item_id=item_id, body=body))
        for tag_id in sorted(set(row.tag_ids) & tag_ids):
            db.add(ToysToLifeTag(item_id=item_id, tag_id=tag_id))


def _restored_case_type(row: BackupLibraryItem) -> CaseType:
    """Newer files carry the case type; older ones only the Steelbook flag."""
    if row.case_type:
        return CaseType(row.case_type)
    return CaseType.STEELBOOK if row.steelbook else CaseType.STANDARD


def _restored_condition(value: str | None) -> CopyCondition | None:
    """Files from before the shared condition scale can carry hardware's old "new"
    condition, now Mint."""
    if not value:
        return None
    return CopyCondition.MINT if value == "new" else CopyCondition(value)


def _restored_whereabouts(row: BackupLibraryItem | BackupUserHardware | BackupUserAccessory) -> dict:
    """Older files have none: the copy is in the collection."""
    return {
        "whereabouts": Whereabouts(row.whereabouts) if row.whereabouts else Whereabouts.IN_COLLECTION,
        "whereabouts_to": row.whereabouts_to,
        "whereabouts_date": date.fromisoformat(row.whereabouts_date) if row.whereabouts_date else None,
        "sold_price": row.sold_price,
    }


def restore_backup(db: Session, payload: BackupPayload, files_zip: Path | None = None) -> BackupRestoreResult:
    """Full replace, not merge: a personal single-instance tool has no sensible way to
    "merge" two libraries (which copy of a duplicate game wins?), so restoring a backup
    means "this is now the whole library" — same as restoring any other disaster-recovery
    backup. A safety snapshot of whatever's about to be wiped is taken first, so even a
    destructive restore is itself recoverable.

    IDs are preserved from the backup file (not re-assigned) so cross-table relationships
    (library_items.game_id, etc.) stay intact without remapping. This is correct as-is for
    SQLite, which derives the next autoincrement id from MAX(rowid) and so can't drift out
    of sync. On Postgres, explicit-PK inserts do NOT advance that table's SERIAL sequence,
    so a future plain INSERT could collide with a restored id — SQLite is the primary
    target (see backend/README.md), so this is a known, documented gap rather than a
    silent one if you run this against Postgres.
    """
    safety_snapshot_path = _write_safety_snapshot(db)

    # ROM files and their saves aren't part of the backup payload (size), but a same-instance
    # restore shouldn't throw away ROMs that still belong to the same copy afterwards.
    # Snapshot them (and their save states) before the wipe, then re-attach each ROM — with
    # its original id, so its save states still point at it — whose library item id comes
    # back with the same game + platform (ids are preserved, see above) and can still hold a
    # ROM; the rest are deleted, rows and files.
    existing_roms = db.execute(
        select(RomFile, LibraryItem.game_id, LibraryItem.platform_id).join(
            LibraryItem, LibraryItem.id == RomFile.library_item_id
        )
    ).all()
    rom_snapshots = [
        {
            "rom": {
                "id": rom.id,
                "library_item_id": rom.library_item_id,
                "original_filename": rom.original_filename,
                "stored_filename": rom.stored_filename,
                "size_bytes": rom.size_bytes,
                "extension": rom.extension,
                "is_archive": rom.is_archive,
                "label": rom.label,
                "sram_stored_filename": rom.sram_stored_filename,
                "sram_size_bytes": rom.sram_size_bytes,
                "sram_updated_at": rom.sram_updated_at,
            },
            "states": [
                {
                    "id": state.id,
                    "rom_file_id": state.rom_file_id,
                    "stored_filename": state.stored_filename,
                    "screenshot_filename": state.screenshot_filename,
                    "screenshot_media_type": state.screenshot_media_type,
                    "size_bytes": state.size_bytes,
                    "created_at": state.created_at,
                }
                for state in rom.save_states
            ],
            "files": [rom.stored_filename, *rom_service.save_files_of(rom)],
            "game_id": game_id,
            "platform_id": platform_id,
        }
        for rom, game_id, platform_id in existing_roms
    ]
    db.execute(delete(RomSaveState))
    db.execute(delete(RomFile))

    # Hardware side, deepest-children-first — independent of the games tables above, but
    # wiped/restored in the same pass so one backup file covers the whole app.
    db.execute(delete(UserDevice))
    db.execute(delete(UserAccessory))
    db.execute(delete(AccessoryCompatibility))
    # Notes, tags and links aren't in the backup payload (nothing to restore), so
    # they must be wiped here too — otherwise they survive as orphans and a restored
    # device/accessory reusing the same id inherits the old one's notes, tags and
    # links (SQLite FK enforcement is off, so the deletes above succeed silently).
    db.execute(delete(DeviceNote))
    db.execute(delete(DeviceTag))
    db.execute(delete(AccessoryNote))
    db.execute(delete(AccessoryTag))
    db.execute(delete(AccessoryDeviceLink))
    db.execute(delete(AccessoryAccessoryLink))
    db.execute(delete(Device))
    db.execute(delete(Accessory))
    db.execute(delete(Manufacturer))
    db.execute(delete(HardwarePlatform))
    db.execute(delete(DeviceType))
    db.execute(delete(AccessoryType))
    db.execute(delete(StorageVariant))
    db.execute(delete(Color))

    db.execute(delete(ToysToLifeCopy))
    db.execute(delete(ToysToLifeNote))
    db.execute(delete(ToysToLifeTag))
    db.execute(update(ToysToLifeItem).values(user_rating=None))
    db.execute(delete(GameTag))
    db.execute(delete(Note))
    db.execute(delete(GameGuide))
    db.execute(delete(PlaySession))
    db.execute(delete(GameProgress))
    db.execute(delete(LibraryItem))
    # Catalog-richness tables (not part of the backup payload itself — see BackupGame's
    # docstring — but they still reference game_id and would otherwise be left as orphans,
    # since a bulk `delete(Game)` doesn't trigger the ORM relationship cascades that
    # `session.delete(some_game_instance)` would).
    db.execute(delete(GameAlternativeName))
    db.execute(delete(GameGenre))
    db.execute(delete(GamePlatform))
    db.execute(delete(GameCompany))
    db.execute(delete(GameFranchise))
    db.execute(delete(GameCollection))
    db.execute(delete(Screenshot))
    db.execute(delete(Artwork))
    db.execute(delete(GameVideo))
    db.execute(delete(ReleaseDate))
    # Epic Store Sync entries keep their ignores but lose their match (the next Import
    # re-matches them). The Epic account itself is never in a backup.
    db.execute(update(EpicLibraryEntry).values(game_id=None))
    db.execute(delete(Game))
    db.execute(delete(Tag))
    db.execute(delete(Region))
    db.execute(delete(Platform))
    db.flush()

    for p in payload.platforms:
        db.add(
            Platform(
                id=p.id, igdb_id=p.igdb_id, name=p.name, slug=p.slug, abbreviation=p.abbreviation, logo_url=p.logo_url
            )
        )
    for r in payload.regions:
        db.add(Region(id=r.id, name=r.name))
    for t in payload.tags:
        db.add(Tag(id=t.id, name=t.name, color=t.color))
    db.flush()

    for g in payload.games:
        db.add(
            Game(
                id=g.id,
                igdb_id=g.igdb_id,
                name=g.name,
                slug=g.slug,
                summary=g.summary,
                storyline=g.storyline,
                igdb_url=g.igdb_url,
                first_release_date=g.first_release_date,
                cover_url=g.cover_url,
                category=GameCategory(g.category) if g.category else None,
                igdb_category_id=g.igdb_category_id,
                parent_game_id=g.parent_game_id,
                local_players_override=g.local_players_override,
                hide_from_public=g.hide_from_public,
                edition=g.edition,
                auto_discovered=g.auto_discovered,
            )
        )
    db.flush()
    for g in payload.games:
        # Only a custom game has these (see BackupGame); in order, so ids keep that order.
        db.add_all(Screenshot(game_id=g.id, url=url) for url in g.screenshot_urls)
        db.add_all(Artwork(game_id=g.id, url=url) for url in g.artwork_urls)
        db.add_all(GameVideo(game_id=g.id, name=v.name, video_id=v.video_id) for v in g.videos)

    for li in payload.library_items:
        db.add(
            LibraryItem(
                id=li.id,
                game_id=li.game_id,
                platform_id=li.platform_id,
                region_id=li.region_id,
                status=LibraryStatus(li.status),
                format=MediaFormat(li.format) if li.format else None,
                digital_storefront=li.digital_storefront,
                rating_board=RatingBoard(li.rating_board) if li.rating_board else None,
                edition=li.edition,
                acquired_at=date.fromisoformat(li.acquired_at) if li.acquired_at else None,
                notes=li.notes,
                case_type=_restored_case_type(li),
                condition=_restored_condition(li.condition),
                **_restored_whereabouts(li),
                purchased_from=li.purchased_from,
                product_code=li.product_code,
                location=li.location,
            )
        )
    # platform_id is required now — a backup taken before per-platform Progress has no way
    # to know which platform a row belonged to, so those rows are dropped on restore rather
    # than guessed at (same data-loss tradeoff already accepted for the schema migration).
    for gp in payload.game_progress:
        if gp.platform_id is None:
            continue
        db.add(
            GameProgress(
                id=gp.id,
                game_id=gp.game_id,
                platform_id=gp.platform_id,
                play_status=PlayStatus(gp.play_status),
                playtime_minutes=gp.playtime_minutes,
                rating=gp.rating,
                review=gp.review,
                started_at=date.fromisoformat(gp.started_at) if gp.started_at else None,
                completed_at=date.fromisoformat(gp.completed_at) if gp.completed_at else None,
                last_played_at=date.fromisoformat(gp.last_played_at) if gp.last_played_at else None,
            )
        )
    for ps in payload.play_sessions:
        if ps.platform_id is None:
            continue
        db.add(
            PlaySession(
                id=ps.id,
                game_id=ps.game_id,
                platform_id=ps.platform_id,
                started_at=datetime.fromisoformat(ps.started_at),
                ended_at=datetime.fromisoformat(ps.ended_at) if ps.ended_at else None,
                duration_minutes=ps.duration_minutes,
                counted_minutes=ps.counted_minutes,
                played_on=date.fromisoformat(ps.played_on) if ps.played_on else None,
                notes=ps.notes,
            )
        )
    for n in payload.notes:
        db.add(Note(id=n.id, game_id=n.game_id, body=n.body))
    for gt in payload.game_tags:
        db.add(GameTag(game_id=gt.game_id, tag_id=gt.tag_id))
    restored_guides = _restore_guide_rows(db, payload, {g.id for g in payload.games})

    for m in payload.manufacturers:
        db.add(Manufacturer(id=m.id, name=m.name))
    for p in payload.hardware_platforms:
        db.add(HardwarePlatform(id=p.id, name=p.name))
    for t in payload.hardware_types:
        db.add(DeviceType(id=t.id, name=t.name))
    for t in payload.accessory_types:
        db.add(AccessoryType(id=t.id, name=t.name))
    for s in payload.storage_variants:
        db.add(StorageVariant(id=s.id, name=s.name))
    for c in payload.colors:
        db.add(Color(id=c.id, name=c.name))
    db.flush()

    for h in payload.hardware:
        db.add(
            Device(
                id=h.id,
                uuid=h.uuid,
                manufacturer_id=h.manufacturer_id,
                hardware_platform_id=h.hardware_platform_id,
                device_type_id=h.hardware_type_id,
                official_name=h.official_name,
                model=h.model,
                revision=h.revision,
                storage_variant_id=h.storage_variant_id,
                color_id=h.color_id,
                external_source=h.external_source,
                external_id=h.external_id,
            )
        )
    for a in payload.accessories:
        db.add(
            Accessory(
                id=a.id,
                uuid=a.uuid,
                manufacturer_id=a.manufacturer_id,
                accessory_type_id=a.accessory_type_id,
                official_name=a.official_name,
                model=a.model,
                release_date=a.release_date,
                color_id=a.color_id,
                image_url=a.image_url,
                external_source=a.external_source,
                external_id=a.external_id,
            )
        )
    db.flush()

    for c in payload.accessory_compatibility:
        db.add(AccessoryCompatibility(accessory_id=c.accessory_id, hardware_platform_id=c.hardware_platform_id))
    db.flush()

    for uh in payload.user_hardware:
        db.add(
            UserDevice(
                id=uh.id,
                device_id=uh.hardware_id,
                status=LibraryStatus(uh.status),
                condition=_restored_condition(uh.condition),
                **_restored_whereabouts(uh),
                purchase_price=uh.purchase_price,
                serial_number=uh.serial_number,
                notes=uh.notes,
            )
        )
    for ua in payload.user_accessories:
        db.add(
            UserAccessory(
                id=ua.id,
                accessory_id=ua.accessory_id,
                status=LibraryStatus(ua.status),
                condition=_restored_condition(ua.condition),
                **_restored_whereabouts(ua),
                purchase_price=ua.purchase_price,
                serial_number=ua.serial_number,
                notes=ua.notes,
            )
        )

    restored_items = {li.id: li for li in payload.library_items}
    orphaned_rom_files: list[str] = []
    restored_guide_files = 0
    restored_images = 0
    included = _included_files(payload, files_zip)
    if included.roms or included.bios:
        _check_files_present(files_zip, payload, included)
    if included.images:
        restored_images = _extract_images(files_zip, payload)
    if included.guides:
        restored_guide_files = _extract_guide_files(files_zip, restored_guides)
    if included.bios:
        # The .zip's BIOS files replace the current ones outright.
        orphaned_rom_files += [b.stored_filename for b in db.scalars(select(BiosFile))]
        db.execute(delete(BiosFile))
        db.flush()
        _extract_files(files_zip, _bios_file_paths(payload))
        for bios in payload.bios_files:
            db.add(BiosFile(
                id=bios.id, system=bios.system, filename=bios.filename, stored_filename=bios.stored_filename,
                size_bytes=bios.size_bytes, md5=bios.md5,
            ))
    if included.roms:
        # A full backup replaces ROMs and saves outright with its own. Files are extracted
        # before the commit (same stored names are simply rewritten), and any old file the
        # backup doesn't reuse is removed once the new rows are committed.
        old_files = [f for snap in rom_snapshots for f in snap["files"]]
        # Drop rows pointing at copies/ROMs the payload doesn't have (a hand-edited file).
        payload.rom_files = [r for r in payload.rom_files if r.library_item_id in restored_items]
        rom_ids = {r.id for r in payload.rom_files}
        payload.rom_save_states = [s for s in payload.rom_save_states if s.rom_file_id in rom_ids]
        _extract_files(files_zip, _rom_file_paths(payload))
        for rom in payload.rom_files:
            db.add(RomFile(
                id=rom.id, library_item_id=rom.library_item_id, label=rom.label,
                original_filename=rom.original_filename, stored_filename=rom.stored_filename,
                size_bytes=rom.size_bytes, extension=rom.extension, is_archive=rom.is_archive,
                sram_stored_filename=rom.sram_stored_filename, sram_size_bytes=rom.sram_size_bytes,
                sram_updated_at=datetime.fromisoformat(rom.sram_updated_at) if rom.sram_updated_at else None,
            ))
        db.flush()
        for state in payload.rom_save_states:
            db.add(RomSaveState(
                id=state.id, rom_file_id=state.rom_file_id, stored_filename=state.stored_filename,
                screenshot_filename=state.screenshot_filename, screenshot_media_type=state.screenshot_media_type,
                size_bytes=state.size_bytes,
                **({"created_at": datetime.fromisoformat(state.created_at)} if state.created_at else {}),
            ))
        kept = set(_rom_file_paths(payload))
        orphaned_rom_files += [f for f in old_files if f not in kept]
        rom_snapshots = []
    if included.bios:
        kept_bios = set(_bios_file_paths(payload))
        orphaned_rom_files = [f for f in orphaned_rom_files if f not in kept_bios]
    # Rendered copies are never taken from a backup: rebuild each from its original, whether
    # it just came out of the zip or was already here (a same-instance restore).
    for guide in restored_guides:
        guide_service.rebuild_rendered(guide)
    for snap in rom_snapshots:
        li = restored_items.get(snap["rom"]["library_item_id"])
        if (
            li is not None
            and li.game_id == snap["game_id"]
            and li.platform_id == snap["platform_id"]
            and rom_service.can_hold_rom(LibraryStatus(li.status), MediaFormat(li.format) if li.format else None)
        ):
            db.add(RomFile(**snap["rom"]))
            db.flush()
            for state in snap["states"]:
                db.add(RomSaveState(**state))
        else:
            orphaned_rom_files.extend(snap["files"])

    _restore_toys_to_life(db, payload.toys_to_life)
    # A backup from before Toys to Life tracked the packs as add-ons of their games (and the
    # starter kits through the games' copies); move that onto the packs. A backup carrying
    # its own toys_to_life rows already has the state where it belongs.
    if not payload.toys_to_life:
        toys_to_life_adoption.adopt_library_state(db)

    db.commit()
    rom_service.delete_files(orphaned_rom_files)
    # Any guide file the restore didn't re-attach (a hand-edited backup, or a JSON restore
    # with no zip) must not linger as an orphan; a JSON restore re-attaches none of them.
    guide_service.clear_folder(keep={name for g in restored_guides for name in guide_service.filenames_of(g)})

    return BackupRestoreResult(
        restored_games=len(payload.games),
        restored_library_items=len(payload.library_items),
        safety_snapshot_path=str(safety_snapshot_path),
        restored_roms=len(payload.rom_files) if included.roms else 0,
        restored_guide_files=restored_guide_files,
        restored_bios_files=len(payload.bios_files) if included.bios else 0,
        restored_images=restored_images,
    )


def _restore_guide_rows(db: Session, payload: BackupPayload, restored_ids: set[int]) -> list[GameGuide]:
    """Rebuilds the Guides & Cheats rows a backup carries. A hand-edited file pointing at a
    game that isn't in the backup is dropped, and a link whose file is missing from the
    payload (a hand-edit, or a file entry the backup never had) becomes a bare entry rather
    than breaking the restore — it still appears in the list, with no content to open."""
    guides: list[GameGuide] = []
    for g in payload.guides:
        if g.game_id not in restored_ids:
            continue
        if g.source == GuideSource.FILE.value and g.stored_filename:
            try:
                guide_service.file_path(g.stored_filename)
            except ValueError:
                # A hand-edited backup pointing outside the guides folder — drop the row
                # rather than letting a crafted filename reach the disk.
                continue
        guide = GameGuide(
            id=g.id,
            game_id=g.game_id,
            name=g.name,
            kind=GuideKind(g.kind),
            platform_id=g.platform_id,
            source=GuideSource(g.source),
            url=g.url,
            original_filename=g.original_filename,
            stored_filename=g.stored_filename,
            media_format=GuideFormat(g.media_format) if g.media_format else None,
            size_bytes=g.size_bytes,
        )
        db.add(guide)
        guides.append(guide)
    db.flush()
    return guides


def _extract_guide_files(files_zip: Path, guides: list[GameGuide]) -> int:
    """Copies each restored file guide's original out of the zip into the private guides
    folder. Only file guides are read; a missing entry is a hand-edited backup, not a
    restore error — the row stays, with no file to open. A docx/md/txt guide is re-rendered
    from its original if it needs one, so the reader works even though the zip never
    carries the rendered copy."""
    count = 0
    with zipfile.ZipFile(files_zip) as archive:
        present = set(archive.namelist())
        for guide in guides:
            if guide.source is not GuideSource.FILE or not guide.stored_filename:
                continue
            member = FULL_BACKUP_GUIDES_PREFIX + _plain_name(guide.stored_filename)
            if member not in present:
                continue
            destination = guide_service.file_path(guide.stored_filename)
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as source, destination.open("wb") as out:
                shutil.copyfileobj(source, out, 1024 * 1024)
            guide_service.rebuild_rendered(guide)
            count += 1
    return count


def _included_files(payload: BackupPayload, files_zip: Path | None) -> BackupIncludedFiles:
    """Which kinds of files this restore replaces: none for a .json; what the .zip says it
    carries; and ROMs, BIOS files and guide files for a pre-change .zip, which always
    carried all three (but never images)."""
    if files_zip is None:
        return BackupIncludedFiles()
    return payload.included_files or BackupIncludedFiles(roms=True, bios=True, guides=True)


def _check_files_present(files_zip: Path | None, payload: BackupPayload, included: BackupIncludedFiles) -> None:
    """Raises before anything is written if a file an included section references isn't in
    the zip, so a broken backup fails cleanly instead of half-restoring."""
    assert files_zip is not None
    with zipfile.ZipFile(files_zip) as archive:
        present = set(archive.namelist())
        relatives = (_rom_file_paths(payload) if included.roms else []) + (
            _bios_file_paths(payload) if included.bios else []
        )
        missing = [r for r in relatives if FULL_BACKUP_FILES_PREFIX + r not in present]
        if missing:
            raise ValueError(f"Backup is missing {len(missing)} file(s), e.g. {missing[0]}")


def _extract_files(files_zip: Path | None, relatives: list[str]) -> None:
    """Copies each named file out of the zip into the private ROM dir. Only referenced
    names are read, and every destination goes through rom_service.rom_dir_path, which
    refuses anything outside the ROM dir. The caller has already checked they're present
    (see _check_files_present)."""
    assert files_zip is not None
    with zipfile.ZipFile(files_zip) as archive:
        for relative in relatives:
            member = FULL_BACKUP_FILES_PREFIX + relative
            destination = rom_service.rom_dir_path(relative)
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as source, destination.open("wb") as out:
                shutil.copyfileobj(source, out, 1024 * 1024)


def _extract_images(files_zip: Path | None, payload: BackupPayload) -> int:
    """Puts back the uploaded images the backup's rows point at, from files/images/ in the
    zip (an image the zip doesn't have is left as it is). Returns how many came back."""
    assert files_zip is not None
    restored = 0
    with zipfile.ZipFile(files_zip) as archive:
        present = set(archive.namelist())
        for member, destination in _uploaded_images(payload):
            if member not in present:
                continue
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(member) as source, destination.open("wb") as out:
                shutil.copyfileobj(source, out, 1024 * 1024)
            restored += 1
    return restored


def parse_backup_payload(raw_json: str) -> BackupPayload:
    return BackupPayload.model_validate(json.loads(raw_json))
