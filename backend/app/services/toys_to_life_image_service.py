import logging
import os
import shutil
import tempfile
import threading
import zipfile
from pathlib import Path

from app.core.config import TOYS_TO_LIFE_IMAGES_DIR
from app.models.toys_to_life import ToysToLifeItem
from app.services.hardware_reference_image_service import slugify

logger = logging.getLogger(__name__)

# Lines whose bundled archive this process has already unpacked, keyed by
# (images dir, line) — the dir is part of the key because tests point the module
# constant at a tmp_path, and one directory's unpacking says nothing about another's.
_unpacked: set[tuple[str, str]] = set()
_line_locks: dict[tuple[str, str], threading.Lock] = {}
_line_locks_guard = threading.Lock()


def image_filename(item: ToysToLifeItem) -> str:
    """`<set number>-<kebab-case name>.png`, e.g. 71203-portal-2-level-pack.png."""
    return f"{item.set_number}-{slugify(item.name)}.png"


def _line_lock(key: tuple[str, str]) -> threading.Lock:
    with _line_locks_guard:
        return _line_locks.setdefault(key, threading.Lock())


def _ensure_line_images_unpacked(line: str) -> None:
    """Unpack the line's bundled image archive into its directory, once per process.

    The pack images ship as backend/static/toys-to-life/<line>.zip — the extracted
    PNGs are gitignored, since 1,300+ loose files don't travel through git hosts.
    Unpacking goes to a temp dir first and each file is then moved into place with
    os.replace, so a concurrent or interrupted run never leaves a half-written PNG
    behind, and re-running simply fills in whatever is still missing. A missing or
    unreadable archive is not an error: resolution falls back to None, as before.
    """
    key = (str(TOYS_TO_LIFE_IMAGES_DIR), line)
    if key in _unpacked:
        return
    archive = TOYS_TO_LIFE_IMAGES_DIR / f"{line}.zip"
    if not archive.is_file():
        return
    with _line_lock(key):
        if key in _unpacked:
            return
        _unpacked.add(key)
        line_dir = TOYS_TO_LIFE_IMAGES_DIR / line
        tmp_dir = Path(tempfile.mkdtemp(prefix=f".unpack-{line}-", dir=TOYS_TO_LIFE_IMAGES_DIR))
        try:
            with zipfile.ZipFile(archive) as bundle:
                bundle.extractall(tmp_dir)
            line_dir.mkdir(parents=True, exist_ok=True)
            for entry in tmp_dir.iterdir():
                if entry.is_file():
                    os.replace(entry, line_dir / entry.name)
        except (OSError, zipfile.BadZipFile):
            logger.warning("Could not unpack Toys to Life images from %s", archive, exc_info=True)
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)


def resolve_image_url(item: ToysToLifeItem) -> str | None:
    """Like the hardware reference shots: no DB column, just a correctly-named file dropped
    into backend/static/toys-to-life/<line>/, checked on the filesystem live. If the file
    isn't there yet but the line's bundled .zip archive is, the archive is unpacked first
    (see _ensure_line_images_unpacked) — that's how the images arrive in a fresh checkout.
    """
    filename = image_filename(item)
    path = TOYS_TO_LIFE_IMAGES_DIR / item.line / filename
    if not path.is_file():
        _ensure_line_images_unpacked(item.line)
    if path.is_file():
        return f"/static/toys-to-life/{item.line}/{filename}"
    return None
