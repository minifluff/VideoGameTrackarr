import enum
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ColumnElement,
    Date,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    and_,
    event,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.mixins import TimestampMixin, UTCDateTime, enum_column


class LibraryStatus(enum.Enum):
    OWNED = "owned"
    WISHLIST = "wishlist"


class MediaFormat(enum.Enum):
    PHYSICAL = "physical"
    DIGITAL = "digital"
    ISO = "iso"
    ROM = "rom"
    ABANDONWARE = "abandonware"
    SUBSCRIPTION = "subscription"
    OTHER = "other"


class RatingBoard(enum.Enum):
    ESRB = "esrb"
    PEGI = "pegi"
    CERO = "cero"
    USK = "usk"
    GRAC = "grac"
    CLASSIND = "classind"
    ACB = "acb"
    IARC = "iarc"


class PlayStatus(enum.Enum):
    # NONE is the empty value ("Not set"); NOT_STARTED is a status the user chose.
    NONE = "none"
    NOT_STARTED = "not_started"
    BACKLOG = "backlog"
    PLAYING = "playing"
    ON_HOLD = "on_hold"
    ENDLESS = "endless"
    COMPLETED = "completed"
    ABANDONED = "abandoned"


class CopyCondition(enum.Enum):
    """A copy's condition, best first: shared by game copies (physical only) and owned
    consoles and accessories. NULL means not set. POOR is worn but working; DAMAGED is broken
    or for parts."""

    SEALED = "sealed"
    MINT = "mint"
    LIKE_NEW = "like_new"
    VERY_GOOD = "very_good"
    GOOD = "good"
    FAIR = "fair"
    POOR = "poor"
    DAMAGED = "damaged"


class CaseType(enum.Enum):
    """Which case a physical copy came in. STANDARD_AND_STEELBOOK is a copy that came with
    both, e.g. a standard case holding the disc plus a separate empty Steelbook."""

    STANDARD = "standard"
    STEELBOOK = "steelbook"
    STANDARD_AND_STEELBOOK = "standard_and_steelbook"

    @property
    def has_steelbook(self) -> bool:
        return self is not CaseType.STANDARD

    @property
    def has_standard_case(self) -> bool:
        return self is not CaseType.STEELBOOK


class Whereabouts(enum.Enum):
    """Where an owned copy is: shared by game copies and owned consoles and accessories. A
    loaned copy is still yours; a sold, traded or lost one no longer counts as owned anywhere
    (see in_collection), but stays listed as history."""

    IN_COLLECTION = "in_collection"
    LOANED = "loaned"
    SOLD = "sold"
    TRADED = "traded"
    LOST = "lost"

    @property
    def in_collection(self) -> bool:
        return self in IN_COLLECTION_WHEREABOUTS

    @property
    def has_recipient(self) -> bool:
        """Loaned, sold or traded to someone: the To (person or store) box applies."""
        return self in (Whereabouts.LOANED, Whereabouts.SOLD, Whereabouts.TRADED)


IN_COLLECTION_WHEREABOUTS = (Whereabouts.IN_COLLECTION, Whereabouts.LOANED)


class WhereaboutsMixin:
    """Whereabouts and its details, on LibraryItem, UserDevice and UserAccessory. Details that
    don't apply to the current value are cleared whenever the row is saved (below), so a copy
    brought back into the collection never keeps a stale buyer, date or price."""

    whereabouts: Mapped[Whereabouts] = mapped_column(
        enum_column(Whereabouts),
        nullable=False,
        default=Whereabouts.IN_COLLECTION,
        server_default=Whereabouts.IN_COLLECTION.value,
        comment="Only meaningful when status=owned — in the collection, loaned, sold, traded or lost",
    )
    whereabouts_to: Mapped[str | None] = mapped_column(
        String(255), comment="Who it was loaned, sold or traded to (person or store)"
    )
    whereabouts_date: Mapped[date | None] = mapped_column(Date, comment="When it was loaned, sold, traded or lost")
    sold_price: Mapped[float | None] = mapped_column(comment="Only meaningful when whereabouts=sold")

    def clear_unused_whereabouts(self) -> None:
        whereabouts = self.whereabouts or Whereabouts.IN_COLLECTION
        if not whereabouts.has_recipient:
            self.whereabouts_to = None
        if whereabouts is Whereabouts.IN_COLLECTION:
            self.whereabouts_date = None
        if whereabouts is not Whereabouts.SOLD:
            self.sold_price = None


def _clear_unused_whereabouts(_mapper: object, _connection: object, target: WhereaboutsMixin) -> None:
    target.clear_unused_whereabouts()


event.listen(WhereaboutsMixin, "before_insert", _clear_unused_whereabouts, propagate=True)
event.listen(WhereaboutsMixin, "before_update", _clear_unused_whereabouts, propagate=True)


def in_collection(model: type[WhereaboutsMixin]) -> ColumnElement[bool]:
    """A copy that counts as owned: owned, and in the collection or on loan."""
    return and_(model.status == LibraryStatus.OWNED, model.whereabouts.in_(IN_COLLECTION_WHEREABOUTS))  # type: ignore[attr-defined]


class LibraryItem(WhereaboutsMixin, TimestampMixin, Base):
    """One row per copy the user owns or wants — mirrors the old `game_status` table but
    splits "which copy do I have" from "how far am I through this game" (see GameProgress).
    """

    __tablename__ = "library_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), index=True, nullable=False)
    # Indexed: platform pages, PC-storefront scoping and the owned-platforms
    # aggregation all join/filter on this column.
    platform_id: Mapped[int | None] = mapped_column(ForeignKey("platforms.id"), index=True)
    region_id: Mapped[int | None] = mapped_column(ForeignKey("regions.id"))

    status: Mapped[LibraryStatus] = mapped_column(enum_column(LibraryStatus), nullable=False, index=True)
    format: Mapped[MediaFormat | None] = mapped_column(enum_column(MediaFormat))
    digital_storefront: Mapped[str | None] = mapped_column(
        String(100), comment="e.g. Steam, PSN, Epic Games — only meaningful when format=digital"
    )
    rating_board: Mapped[RatingBoard | None] = mapped_column(enum_column(RatingBoard))
    edition: Mapped[str | None] = mapped_column(
        String(255), comment="Free text for now; revisit as a structured table if IGDB editions data improves"
    )
    price: Mapped[float | None] = mapped_column()
    target_price: Mapped[float | None] = mapped_column(
        comment="Only meaningful when status=wishlist — flags this row on sale once the price drops to or below this"
    )
    track_for_sales: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
        comment="Wishlist rows are tracked for sales by default; uncheck to exclude from ITAD/PlatPrices",
    )
    # When this copy was acquired. No column default on purpose: a Python-side
    # default also fires for an explicitly-passed None, so it would stamp
    # today's date onto CSV-import and backup-restore rows that genuinely have
    # no date. Auto-fill lives at the add sites instead — the create route and
    # the Steam/GOG syncs stamp today when no date is given.
    acquired_at: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)
    case_type: Mapped[CaseType] = mapped_column(
        enum_column(CaseType),
        nullable=False,
        default=CaseType.STANDARD,
        server_default=CaseType.STANDARD.value,
        comment="Only meaningful when format=physical — standard case, Steelbook, or both",
    )
    condition: Mapped[CopyCondition | None] = mapped_column(
        enum_column(CopyCondition),
        comment="Only meaningful when format=physical — NULL means not set",
    )
    # Shown in the copy form for owned copies only, but kept when a copy flips to wishlist so
    # nothing is lost by flipping it back.
    purchased_from: Mapped[str | None] = mapped_column(
        String(100), comment="Where this copy was bought (e.g. Humble Bundle) — separate from digital_storefront"
    )
    product_code: Mapped[str | None] = mapped_column(
        String(64), comment="The copy's product or serial code, e.g. BLES-01234"
    )
    location: Mapped[str | None] = mapped_column(String(255), comment="Where the copy is kept, e.g. Shelf B")

    game: Mapped["Game"] = relationship()  # noqa: F821
    platform: Mapped["Platform | None"] = relationship()  # noqa: F821
    region: Mapped["Region | None"] = relationship()  # noqa: F821
    # A copy can hold several ROMs (e.g. regional revisions), oldest first. The ORM cascade
    # only covers the rows — files on disk are removed by rom_service, which every delete path
    # (single copy, whole game, format/status change, restore) goes through.
    roms: Mapped[list["RomFile"]] = relationship(
        back_populates="library_item", cascade="all, delete-orphan", order_by="RomFile.id"
    )


class RomFile(TimestampMixin, Base):
    """A user-uploaded ROM/disc image/abandonware archive attached to one owned platform
    copy, playable in-browser via EmulatorJS when its platform + file type map to a bundled
    core. Deliberately stores no core: playability is resolved at read time from
    emulation_cores.py, so adding a core later lights up files uploaded before it existed."""

    __tablename__ = "rom_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    library_item_id: Mapped[int] = mapped_column(ForeignKey("library_items.id"), index=True, nullable=False)
    # Optional, user-given — tells several ROMs on one copy apart (e.g. "USA Rev 1").
    label: Mapped[str | None] = mapped_column(String(100))
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_filename: Mapped[str] = mapped_column(
        String(64), nullable=False, comment="uuid-based name on disk — never derived from user input"
    )
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    extension: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        comment="The playable file's extension — the upload's own, or the detected inner file's for a zip",
    )
    is_archive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    # The game's own battery/SRAM save ("in-game save"), synced from the player — at most one
    # per ROM, replaced on every sync. Paths are relative to rom_service.get_rom_dir().
    sram_stored_filename: Mapped[str | None] = mapped_column(String(64))
    sram_size_bytes: Mapped[int | None] = mapped_column(Integer)
    sram_updated_at: Mapped[datetime | None] = mapped_column(UTCDateTime())

    library_item: Mapped["LibraryItem"] = relationship(back_populates="roms")
    save_states: Mapped[list["RomSaveState"]] = relationship(
        back_populates="rom_file",
        cascade="all, delete-orphan",
        order_by="RomSaveState.id.desc()",
    )


class BiosFile(TimestampMixin, Base):
    """A console BIOS the user dumped themselves and uploaded (Settings → Emulation), needed by
    some emulator cores (see emulation_cores.BIOS_SYSTEMS). One file per accepted filename per
    system; stored privately next to the ROMs and only ever served to the player through a
    short-lived signed URL."""

    __tablename__ = "bios_files"
    __table_args__ = (UniqueConstraint("system", "filename"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    system: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    filename: Mapped[str] = mapped_column(String(100), nullable=False, comment="The exact name the core expects")
    stored_filename: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    md5: Mapped[str] = mapped_column(String(32), nullable=False)


class RomSaveState(TimestampMixin, Base):
    """One EmulatorJS save state (a full emulator snapshot) for a ROM, taken with the player's
    Save State button. Unlimited per ROM — the user deletes them by hand. Only meaningful
    for the exact ROM file it was taken on, so replacing the ROM deletes them (rom_service)."""

    __tablename__ = "rom_save_states"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    rom_file_id: Mapped[int] = mapped_column(ForeignKey("rom_files.id"), index=True, nullable=False)
    stored_filename: Mapped[str] = mapped_column(
        String(64), nullable=False, comment="Relative to the ROM dir, uuid-based — never derived from user input"
    )
    screenshot_filename: Mapped[str | None] = mapped_column(String(64))
    screenshot_media_type: Mapped[str | None] = mapped_column(String(32))
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)

    rom_file: Mapped["RomFile"] = relationship(back_populates="save_states")


class GameProgress(TimestampMixin, Base):
    """One row per (game, platform) — a game owned on multiple platforms tracks progress
    separately for each, since playtime/status on one copy says nothing about another."""

    __tablename__ = "game_progress"
    __table_args__ = (UniqueConstraint("game_id", "platform_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), index=True, nullable=False)
    # Standalone index (the (game_id, platform_id) unique pair only leads with game_id).
    platform_id: Mapped[int] = mapped_column(ForeignKey("platforms.id"), index=True, nullable=False)

    play_status: Mapped[PlayStatus] = mapped_column(enum_column(PlayStatus), nullable=False, default=PlayStatus.NONE)
    playtime_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    rating: Mapped[float | None] = mapped_column()
    review: Mapped[str | None] = mapped_column(Text)

    started_at: Mapped[date | None] = mapped_column(Date)
    completed_at: Mapped[date | None] = mapped_column(Date)
    last_played_at: Mapped[date | None] = mapped_column(Date)

    game: Mapped["Game"] = relationship()  # noqa: F821
    platform: Mapped["Platform"] = relationship()  # noqa: F821


class PlaySession(Base):
    """One logged stretch of play. It feeds that platform's GameProgress (see
    progress_service): its minutes are added to the playtime and it moves last played on.
    GameProgress keeps the running total, so a session remembers what it added."""

    __tablename__ = "play_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), index=True, nullable=False)
    platform_id: Mapped[int] = mapped_column(ForeignKey("platforms.id"), nullable=False)
    started_at: Mapped[datetime] = mapped_column(UTCDateTime(), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(UTCDateTime())
    duration_minutes: Mapped[int | None] = mapped_column(Integer)
    # The minutes this session added to its GameProgress playtime, taken off again when it's
    # edited or deleted: 0 while it has no duration yet, null when it isn't added (the user
    # said so, it predates this, or a Steam Sync replaced the playtime).
    counted_minutes: Mapped[int | None] = mapped_column(Integer)
    # The day it was played where the user is (started_at/ended_at are stored in UTC, which
    # can be a different day). Null on sessions from before this existed.
    played_on: Mapped[date | None] = mapped_column(Date)
    notes: Mapped[str | None] = mapped_column(Text)

    game: Mapped["Game"] = relationship()  # noqa: F821
    platform: Mapped["Platform"] = relationship()  # noqa: F821


class Note(TimestampMixin, Base):
    __tablename__ = "notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), index=True, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)

    game: Mapped["Game"] = relationship()  # noqa: F821


class GuideKind(enum.Enum):
    GUIDE = "guide"
    CHEAT = "cheat"


class GuideSource(enum.Enum):
    FILE = "file"
    LINK = "link"


class GuideFormat(enum.Enum):
    PDF = "pdf"
    DOCX = "docx"
    MD = "md"
    TXT = "txt"


class GameGuide(TimestampMixin, Base):
    """A guide or cheat sheet kept with a game: an uploaded file (stored privately under
    guide_service.get_guide_dir(), served only through signed links) or a saved link. Never
    shown on share pages. Deleted with its game in game_repository.delete_game_with_addons."""

    __tablename__ = "game_guides"
    __table_args__ = (
        CheckConstraint(
            "(source = 'link' AND url IS NOT NULL AND stored_filename IS NULL)"
            " OR (source = 'file' AND url IS NULL AND stored_filename IS NOT NULL)",
            name="source",  # → ck_game_guides_source via the naming convention
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    kind: Mapped[GuideKind] = mapped_column(enum_column(GuideKind), nullable=False)
    platform_id: Mapped[int | None] = mapped_column(ForeignKey("platforms.id"))
    source: Mapped[GuideSource] = mapped_column(enum_column(GuideSource), nullable=False)
    url: Mapped[str | None] = mapped_column(String(2048))
    original_filename: Mapped[str | None] = mapped_column(String(255))
    stored_filename: Mapped[str | None] = mapped_column(
        String(64), comment="uuid-based name on disk — never derived from user input"
    )
    rendered_filename: Mapped[str | None] = mapped_column(
        String(64), comment="sanitised HTML (docx/md) or UTF-8 copy (non-UTF-8 txt), rebuilt on restore"
    )
    media_format: Mapped[GuideFormat | None] = mapped_column(enum_column(GuideFormat))
    size_bytes: Mapped[int | None] = mapped_column(Integer)

    game: Mapped["Game"] = relationship()  # noqa: F821
    platform: Mapped["Platform | None"] = relationship()  # noqa: F821


class Tag(Base):
    __tablename__ = "tags"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    color: Mapped[str | None] = mapped_column(String(20), comment="hex color for UI chips")
    text_color: Mapped[str | None] = mapped_column(String(20), comment="hex text color for UI chips")


class GameTag(Base):
    __tablename__ = "game_tags"

    game_id: Mapped[int] = mapped_column(ForeignKey("games.id"), primary_key=True)
    tag_id: Mapped[int] = mapped_column(ForeignKey("tags.id"), primary_key=True)

    game: Mapped["Game"] = relationship()  # noqa: F821
    tag: Mapped["Tag"] = relationship()
