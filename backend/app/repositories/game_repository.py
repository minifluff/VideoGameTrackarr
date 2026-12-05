import enum
import random
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import ColumnElement, Integer, Select, and_, case, cast, delete, exists, func, or_, select, update
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.search_keys import search_key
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
    ReleaseDate,
    Screenshot,
)
from app.models.epic import EpicLibraryEntry
from app.models.gog import GogLibraryEntry, GogWishlistEntry
from app.models.library import (
    CaseType,
    CopyCondition,
    GameGuide,
    GameProgress,
    GameTag,
    LibraryItem,
    LibraryStatus,
    MediaFormat,
    Note,
    PlaySession,
    PlayStatus,
    RomFile,
    RomSaveState,
    Whereabouts,
    in_collection,
)
from app.models.playnite import PlayniteLibraryEntry
from app.models.steam import SteamLibraryEntry, SteamWishlistEntry
from app.repositories import toys_to_life_repository
from app.services import guide_service

# Repositories only add/flush/delete — they never commit. The service (or script) that
# calls them owns the transaction boundary, so a multi-step use case (e.g. importing a
# game plus its addons) commits exactly once, atomically.

# A bare IGDB id ("12345") or an "igdb:12345" paste — the same shape the IGDB
# search endpoint accepts (see api/routes/igdb.py). _apply_optional_game_filters
# matches it against Game.igdb_id.
_IGDB_ID_SEARCH_PATTERN = re.compile(r"^(?:igdb:)?(\d+)$", re.IGNORECASE)


@dataclass
class GameWithStatus:
    """A Game plus whether it's owned/wishlisted (and its play status/rating, if any),
    computed fresh via EXISTS/correlated-scalar-subquery on every query — never a stored
    counter that could drift out of sync with the library_items it's derived from."""

    game: Game
    owned: bool
    wishlisted: bool
    play_status: PlayStatus | None
    rating: float | None
    # The Date Added sort's effective date, as unix seconds (see
    # _effective_date_added_epoch) — only populated by list_top_level_games;
    # the single-game and addons queries leave the default None.
    date_added: int | None = None


def platform_copy_exists(
    game_id_column: ColumnElement[int],
    platform_id: int,
    media_format: MediaFormat | None = None,
    storefront: str | None = None,
) -> ColumnElement[bool]:
    """A library copy (owned or wishlisted) on this platform — optionally only one in this
    format and, for digital copies, from this storefront (None meaning "no storefront set").
    Every condition is on the *same* copy, so a game owned on Steam but wishlisted on GOG
    matches each storefront on its own. Copies with no format count as "other"."""
    conditions = [LibraryItem.game_id == game_id_column, LibraryItem.platform_id == platform_id]
    if media_format is not None:
        if media_format == MediaFormat.OTHER:
            conditions.append(or_(LibraryItem.format == MediaFormat.OTHER, LibraryItem.format.is_(None)))
        else:
            conditions.append(LibraryItem.format == media_format)
        if media_format == MediaFormat.DIGITAL:
            conditions.append(func.coalesce(LibraryItem.digital_storefront, "") == (storefront or ""))
    return exists().where(*conditions)


def _owned_exists(game_id_column: ColumnElement[int]) -> ColumnElement[bool]:
    # A game is owned while a copy is in the collection or on loan: sold, traded and lost copies
    # are history.
    return exists().where(LibraryItem.game_id == game_id_column, in_collection(LibraryItem))


def _wishlisted_exists(game_id_column: ColumnElement[int]) -> ColumnElement[bool]:
    return exists().where(LibraryItem.game_id == game_id_column, LibraryItem.status == LibraryStatus.WISHLIST)


# A game can now have GameProgress on multiple platforms (one owned copy each). Game-level
# views (list/card/dashboard) can only show one status, so these pick a single "representative"
# row via priority order — Playing, Endless, Completed, On hold, Backlog, Not started,
# Abandoned, then None —
# rather than assuming (as before per-platform tracking) that at most one row exists.
_PLAY_STATUS_PRIORITY = case(
    (GameProgress.play_status == PlayStatus.PLAYING, 0),
    (GameProgress.play_status == PlayStatus.ENDLESS, 1),
    (GameProgress.play_status == PlayStatus.COMPLETED, 2),
    (GameProgress.play_status == PlayStatus.ON_HOLD, 3),
    (GameProgress.play_status == PlayStatus.BACKLOG, 4),
    (GameProgress.play_status == PlayStatus.NOT_STARTED, 5),
    (GameProgress.play_status == PlayStatus.ABANDONED, 6),
    else_=7,
)


def _play_status_subquery(game_id_column: ColumnElement[int]) -> ColumnElement[PlayStatus | None]:
    return (
        select(GameProgress.play_status)
        .where(GameProgress.game_id == game_id_column)
        .order_by(_PLAY_STATUS_PRIORITY)
        .limit(1)
        .scalar_subquery()
    )


def _rating_subquery(game_id_column: ColumnElement[int]) -> ColumnElement[float | None]:
    # Rides along with the same representative row as _play_status_subquery, so a game's
    # card badge and "your rating" reflect the same platform's progress consistently.
    return (
        select(GameProgress.rating)
        .where(GameProgress.game_id == game_id_column)
        .order_by(_PLAY_STATUS_PRIORITY)
        .limit(1)
        .scalar_subquery()
    )


def _row_to_game_with_status(row: Any) -> GameWithStatus:
    return GameWithStatus(
        game=row[0],
        owned=bool(row[1]),
        wishlisted=bool(row[2]),
        play_status=row[3],
        rating=row[4],
        # Only list_top_level_games selects the sixth column; the single-game
        # and addons queries select five.
        date_added=row[5] if len(row) > 5 else None,
    )


# What counts as a browsable "game" in the main games list / Dashboard / a Collection's or
# Series' own Details page (see _is_browsable_game's other callers in
# collection_repository.py/franchise_repository.py), as opposed to something only reachable
# through a parent's Addons tab (DLC/expansion/pack — kept off this list via parent_game_id
# already) or that's just metadata noise around a real game rather than something a user
# tracks as its own entry — community mods, seasons, updates, forks, episodes. Mirrors
# igdb_client._BROWSABLE_GAME_TYPES (search/import only ever offer these same categories to
# add in the first place) and frontend AddGame.tsx's ADDABLE_CATEGORIES — keep all three in
# sync. NULL stays included: better to show an unclassifiable game than silently hide it
# because IGDB never returned a category for it.
_BROWSABLE_CATEGORIES = (
    GameCategory.MAIN_GAME,
    GameCategory.BUNDLE,
    GameCategory.STANDALONE_EXPANSION,
    GameCategory.REMAKE,
    GameCategory.REMASTER,
    GameCategory.EXPANDED_GAME,
    GameCategory.PORT,
)


def _is_browsable_game(category_column: ColumnElement[GameCategory | None]) -> ColumnElement[bool]:
    return category_column.in_(_BROWSABLE_CATEGORIES) | category_column.is_(None)


def is_top_level_browsable(game: Game) -> bool:
    """Python-side twin of list_top_level_games' base .where(): whether a loaded game would
    appear on the main Games list (and so on the public share page)."""
    return game.parent_game_id is None and (game.category is None or game.category in _BROWSABLE_CATEGORIES)


class GameSortOption(enum.Enum):
    """The Games list previously had no sort options at all (always a hardcoded
    Game.name ascending) — a genuinely new capability, not an extension of an existing one."""

    NAME_ASC = "name_asc"
    NAME_DESC = "name_desc"
    RELEASE_DATE_ASC = "release_date_asc"
    RELEASE_DATE_DESC = "release_date_desc"
    # When the game was added here (its row's created_at).
    DATE_ADDED_DESC = "date_added_desc"
    DATE_ADDED_ASC = "date_added_asc"
    # One pair per Table view column (see _order_by_for_sort for each order).
    TYPE_ASC = "type_asc"
    TYPE_DESC = "type_desc"
    PLATFORMS_ASC = "platforms_asc"
    PLATFORMS_DESC = "platforms_desc"
    PLAY_STATUS_ASC = "play_status_asc"
    PLAY_STATUS_DESC = "play_status_desc"
    RATING_ASC = "rating_asc"
    RATING_DESC = "rating_desc"
    LIBRARY_ASC = "library_asc"
    LIBRARY_DESC = "library_desc"
    # The On sale / Missing / Custom chips. On sale isn't a column (it's worked out from the
    # price providers in Python), so these sort by name here and the routes reorder with
    # game_service.sort_by_labels.
    LABELS_ASC = "labels_asc"
    LABELS_DESC = "labels_desc"


class ReleaseStatus(enum.Enum):
    """Released vs not out yet, by first_release_date against today. An IGDB game with no
    release date at all is still announced/TBA, so it counts as upcoming; a custom game with
    none simply wasn't given one, so it's neither."""

    RELEASED = "released"
    UPCOMING = "upcoming"


# Sorts that read a game's copies, progress, rating or sale state — kept off the public share
# page, which doesn't show them (see routes/public.py).
PRIVATE_SORTS = frozenset(
    {
        GameSortOption.PLATFORMS_ASC,
        GameSortOption.PLATFORMS_DESC,
        GameSortOption.PLAY_STATUS_ASC,
        GameSortOption.PLAY_STATUS_DESC,
        GameSortOption.RATING_ASC,
        GameSortOption.RATING_DESC,
        GameSortOption.LABELS_ASC,
        GameSortOption.LABELS_DESC,
    }
)


def _rank(value: ColumnElement[Any], order: list[Any]) -> ColumnElement[int | None]:
    """A value's position in a fixed order, NULL for anything not in it."""
    return case(*((value == item, index) for index, item in enumerate(order)), else_=None)


# Type: browsable games in a fixed order (labels are translated, so not A-Z), then add-ons.
_TYPE_ORDER = [
    GameCategory.MAIN_GAME,
    GameCategory.REMAKE,
    GameCategory.REMASTER,
    GameCategory.EXPANDED_GAME,
    GameCategory.STANDALONE_EXPANSION,
    GameCategory.PORT,
    GameCategory.BUNDLE,
    GameCategory.DLC_ADDON,
    GameCategory.EXPANSION,
    GameCategory.PACK,
    GameCategory.EPISODE,
    GameCategory.SEASON,
    GameCategory.MOD,
    GameCategory.FORK,
    GameCategory.UPDATE,
]
# The same priority the card's representative status uses (see _PLAY_STATUS_PRIORITY):
# Playing, Endless, Completed, On hold, Backlog, Not started, Abandoned.
_PLAY_STATUS_ORDER = [
    PlayStatus.PLAYING,
    PlayStatus.ENDLESS,
    PlayStatus.ON_HOLD,
    PlayStatus.BACKLOG,
    PlayStatus.NOT_STARTED,
    PlayStatus.COMPLETED,
    PlayStatus.ABANDONED,
]


def _first_copy_platform(game_id_column: ColumnElement[int]) -> ColumnElement[str | None]:
    # The first of the platform labels the cards list (abbreviation when IGDB has one,
    # falling back to the full name).
    return (
        select(func.min(func.coalesce(Platform.abbreviation, Platform.name)))
        .join(LibraryItem, LibraryItem.platform_id == Platform.id)
        .where(LibraryItem.game_id == game_id_column)
        .scalar_subquery()
    )


def _library_rank(game_id_column: ColumnElement[int]) -> ColumnElement[int | None]:
    # Owned + wishlisted, owned, wishlisted; NULL (last either way) for neither.
    owned = _owned_exists(game_id_column)
    wishlisted = _wishlisted_exists(game_id_column)
    return case((and_(owned, wishlisted), 0), (owned, 1), (wishlisted, 2), else_=None)


def _effective_date_added_epoch(now: datetime | None = None) -> ColumnElement[int]:
    """The Date Added sort's effective date, as unix seconds.

    Normally a game's row creation time (Game.created_at). But a game added before it
    released — a preorder or wishlist entry, say — would otherwise sit buried under
    everything added since, even though it only just came out. So when the game's
    first release date is newer than its added date *and* that release date has
    already passed, the release date wins instead. A future release date never wins:
    an unreleased game keeps its added date until release day arrives.

    The latest acquired date across the game's owned copies counts the same way:
    a copy picked up long after the game was added still makes the game newly
    added. Wishlist copies don't count (never acquired), and a future acquired
    date never wins, same as a future release.

    Both sides are compared as unix seconds: first_release_date already is one, and
    created_at is converted with SQLite's strftime (this app's database is SQLite —
    see _game_modes_clause's json_each note for the same assumption). An acquired
    date is date-only, so its epoch is that day at midnight UTC.
    """
    now_ts = int((now or datetime.now(UTC)).timestamp())
    added_epoch = cast(func.strftime("%s", Game.created_at), Integer)
    base = case(
        (
            and_(
                Game.first_release_date.is_not(None),
                Game.first_release_date <= now_ts,
                Game.first_release_date > added_epoch,
            ),
            Game.first_release_date,
        ),
        else_=added_epoch,
    )
    latest_acquired_epoch = (
        select(func.max(cast(func.strftime("%s", LibraryItem.acquired_at), Integer)))
        .where(
            LibraryItem.game_id == Game.id,
            in_collection(LibraryItem),
            LibraryItem.acquired_at.is_not(None),
        )
        .scalar_subquery()
    )
    return case(
        (
            and_(
                latest_acquired_epoch.is_not(None),
                latest_acquired_epoch <= now_ts,
                latest_acquired_epoch > base,
            ),
            latest_acquired_epoch,
        ),
        else_=base,
    )


def _order_by_for_sort(sort: GameSortOption) -> list[ColumnElement[Any]]:
    """The sort's own order, empty values (no date, no rating, not in the library...) last
    in either direction, then by name so ties read A-Z."""
    if sort == GameSortOption.NAME_DESC:
        return [Game.name.desc()]
    value: ColumnElement[Any]
    if sort in (GameSortOption.RELEASE_DATE_ASC, GameSortOption.RELEASE_DATE_DESC):
        value = Game.first_release_date
    elif sort in (GameSortOption.DATE_ADDED_ASC, GameSortOption.DATE_ADDED_DESC):
        value = _effective_date_added_epoch()
    elif sort in (GameSortOption.TYPE_ASC, GameSortOption.TYPE_DESC):
        value = _rank(Game.category, _TYPE_ORDER)
    elif sort in (GameSortOption.PLATFORMS_ASC, GameSortOption.PLATFORMS_DESC):
        value = _first_copy_platform(Game.id)
    elif sort in (GameSortOption.PLAY_STATUS_ASC, GameSortOption.PLAY_STATUS_DESC):
        value = _rank(_play_status_subquery(Game.id), _PLAY_STATUS_ORDER)
    elif sort in (GameSortOption.RATING_ASC, GameSortOption.RATING_DESC):
        value = _rating_subquery(Game.id)
    elif sort in (GameSortOption.LIBRARY_ASC, GameSortOption.LIBRARY_DESC):
        value = _library_rank(Game.id)
    else:
        # NAME_ASC, and LABELS_* (reordered by game_service.sort_by_labels afterwards).
        return [Game.name.asc()]
    direction = value.desc() if sort.value.endswith("_desc") else value.asc()
    return [value.is_(None), direction, Game.name.asc()]


def name_matches(game: Any, search: str) -> ColumnElement[bool]:
    """Whether a game's name or one of its IGDB alternative names contains the search text,
    ignoring case, spaces, punctuation and accents: "gta 6" finds Grand Theft Auto VI through
    its "GTA 6" alternative name, and "gtav" finds "GTA V". Both sides are compared as search
    keys (app/core/search_keys.py), which also leaves no LIKE wildcards in the pattern. A
    query with no letters or digits at all (e.g. "+") falls back to a plain name match."""
    key = search_key(search)
    if not key:
        # Escaped, so a search for "%" or "_" means that character, not "anything".
        literal = search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        return game.name.ilike(f"%{literal}%", escape="\\")
    pattern = f"%{key}%"
    return or_(
        game.search_key.like(pattern),
        exists().where(GameAlternativeName.game_id == game.id, GameAlternativeName.search_key.like(pattern)),
    )


def matched_alternative_names(db: Session, game_ids: list[int], search: str) -> dict[int, str]:
    """For games whose own name doesn't explain the match, the first alternative name that
    does: game id → that name. Lets a result list say why "Grand Theft Auto VI" turned up
    for "gta 6". The library search splits into words (see _apply_optional_game_filters),
    so each word is checked in turn: a word counts as alias-matched when the game's own
    name key doesn't contain it but one of its alternative names does."""
    if not game_ids:
        return {}
    matches: dict[int, str] = {}
    for word in search.split():
        key = search_key(word)
        if not key:
            continue
        pattern = f"%{key}%"
        rows = db.execute(
            select(GameAlternativeName.game_id, GameAlternativeName.name)
            .join(Game, Game.id == GameAlternativeName.game_id)
            .where(
                GameAlternativeName.game_id.in_(game_ids),
                GameAlternativeName.search_key.like(pattern),
                ~Game.search_key.like(pattern),
            )
            .order_by(GameAlternativeName.game_id, GameAlternativeName.id)
        )
        for game_id, name in rows:
            matches.setdefault(game_id, name)
    return matches


def _maybe_negate(clause: ColumnElement[bool], exclude: bool) -> ColumnElement[bool]:
    """Flips a filter's own predicate when its "Exclude" toggle is on — "show everything
    except what's selected" is just the logical negation of the same clause inclusion
    already uses, so every filter gets negative filtering for free with no new query shape."""
    return ~clause if exclude else clause



def _match_values(
    build: Callable[[list[Any]], ColumnElement[bool]], values: list[Any], match_all: bool
) -> ColumnElement[bool]:
    """A list filter's "Any"/"All" choice. Any is one clause over every selected value
    ("has at least one of these"); All is one clause per value, ANDed ("has every one of
    these"). Both go through the same builder, so Exclude (_maybe_negate) composes with
    either: Exclude + All hides only games that match every selected value."""
    if match_all and len(values) > 1:
        return and_(*(build([value]) for value in values))
    return build(values)


def _game_modes_clause(modes: list[str]) -> ColumnElement[bool]:
    """Matches when the game's IGDB game_modes JSON list contains any of these mode names.
    SQLite's json_each expands the stored list inside an EXISTS subquery — the same shape
    as every other many-value filter above. Games with no modes recorded (NULL/empty)
    simply never match, and do match when the Exclude toggle is on."""
    each = func.json_each(Game.game_modes).table_valued("value")
    return exists(select(1).select_from(each).where(each.c.value.in_(modes)))


def _platform_scope_clause(scopes: list[str], game: Any = Game) -> ColumnElement[bool]:
    """A Platforms-page card as a filter value: "<platform id>", or "<platform id>:<format>:
    <storefront>" for a PC storefront card (PC · Steam, PC · GOG, ...) — the same copy rule as
    that card's own page (platform_copy_exists), so the filter and the card always agree.
    `game` is Game itself (this helper is only ever called against the unaliased Game)."""
    clauses = []
    for scope in scopes:
        platform_id, _, rest = scope.partition(":")
        media_format, _, storefront = rest.partition(":")
        clauses.append(
            platform_copy_exists(
                game.id, int(platform_id), MediaFormat(media_format) if media_format else None, storefront or None
            )
        )
    return or_(*clauses)


def _release_status_clause(statuses: list[ReleaseStatus]) -> ColumnElement[bool]:
    now = int(datetime.now(UTC).timestamp())
    released = and_(Game.first_release_date.is_not(None), Game.first_release_date <= now)
    upcoming = or_(
        Game.first_release_date > now, and_(Game.first_release_date.is_(None), Game.igdb_id.is_not(None))
    )
    clauses = []
    if ReleaseStatus.RELEASED in statuses:
        clauses.append(released)
    if ReleaseStatus.UPCOMING in statuses:
        clauses.append(upcoming)
    return or_(*clauses)


def _year_start(year: int) -> int:
    return int(datetime(year, 1, 1, tzinfo=UTC).timestamp())


def _play_status_clause(statuses: list[PlayStatus]) -> ColumnElement[bool]:
    """Matches when *any* of the game's platforms has one of these statuses, the same "any
    copy" rule the platform/format filters use, not the single priority-picked status a card
    shows (_play_status_subquery). NONE ("Not set") can't be a plain IN value: most games
    without a status have no GameProgress row at all, so it means "no platform has a real
    status yet" instead. NOT_STARTED is a status the user chose, so it's a plain IN value."""
    clauses = []
    started = [status for status in statuses if status != PlayStatus.NONE]
    if started:
        clauses.append(exists().where(GameProgress.game_id == Game.id, GameProgress.play_status.in_(started)))
    if PlayStatus.NONE in statuses:
        clauses.append(~exists().where(GameProgress.game_id == Game.id, GameProgress.play_status != PlayStatus.NONE))
    return or_(*clauses)

def _condition_clause(conditions: list[CopyCondition]) -> ColumnElement[bool]:
    """Any *physical* copy in one of these conditions, like the format filter. Copies with no
    condition set never match."""
    return exists().where(
        LibraryItem.game_id == Game.id,
        LibraryItem.format == MediaFormat.PHYSICAL,
        LibraryItem.condition.in_(conditions),
    )


def _whereabouts_clause(values: list[Whereabouts]) -> ColumnElement[bool]:
    """Any *owned* copy with one of these whereabouts. Wishlist copies never match."""
    return exists().where(
        LibraryItem.game_id == Game.id,
        LibraryItem.status == LibraryStatus.OWNED,
        LibraryItem.whereabouts.in_(values),
    )


def _copy_text_clause(column: Any, values: list[str]) -> ColumnElement[bool]:
    """Purchased from / Location: any copy still in the collection with one of these values.
    The fields are owned-only in the copy form, so a value left on a copy moved to the
    wishlist doesn't count, and nor does a sold, traded or lost copy."""
    return exists().where(
        LibraryItem.game_id == Game.id,
        in_collection(LibraryItem),
        column.in_(values),
    )


def _apply_optional_game_filters(
    stmt: Select[Any],
    *,
    search: str | None = None,
    platform_ids: list[int] | None = None,
    platform_exclude: bool = False,
    platform_match_all: bool = False,
    tag_ids: list[int] | None = None,
    tag_exclude: bool = False,
    tag_match_all: bool = False,
    genre_ids: list[int] | None = None,
    genre_exclude: bool = False,
    genre_match_all: bool = False,
    game_modes: list[str] | None = None,
    game_mode_exclude: bool = False,
    game_mode_match_all: bool = False,
    collection_ids: list[int] | None = None,
    collection_exclude: bool = False,
    collection_match_all: bool = False,
    franchise_ids: list[int] | None = None,
    franchise_exclude: bool = False,
    franchise_match_all: bool = False,
    categories: list[GameCategory] | None = None,
    category_exclude: bool = False,
    formats: list[MediaFormat] | None = None,
    format_exclude: bool = False,
    format_match_all: bool = False,
    storefronts: list[str] | None = None,
    storefront_exclude: bool = False,
    storefront_match_all: bool = False,
    purchased_from: list[str] | None = None,
    purchased_from_exclude: bool = False,
    purchased_from_match_all: bool = False,
    locations: list[str] | None = None,
    location_exclude: bool = False,
    location_match_all: bool = False,
    play_statuses: list[PlayStatus] | None = None,
    play_status_exclude: bool = False,
    play_status_match_all: bool = False,
    steelbook_only: bool = False,
    conditions: list[CopyCondition] | None = None,
    condition_exclude: bool = False,
    condition_match_all: bool = False,
    whereabouts: list[Whereabouts] | None = None,
    whereabouts_exclude: bool = False,
    whereabouts_match_all: bool = False,
    unlinked_only: bool = False,
    hide_with_cover_art: bool = False,
    platform_scopes: list[str] | None = None,
    release_statuses: list[ReleaseStatus] | None = None,
    release_year_from: int | None = None,
    release_year_to: int | None = None,
    local_players_min: int | None = None,
    online_multiplayer_only: bool = False,
    coop_only: bool = False,
    time_to_beat_min: int | None = None,
    time_to_beat_max: int | None = None,
    rating_min: int | None = None,
    sort: GameSortOption = GameSortOption.NAME_ASC,
) -> Select[Any]:
    """The Games list's whole optional filter set (search + 8 dimensions + sort), factored
    out of list_top_level_games so the Collection/Series "Addons" queries
    (collection_repository.list_addons_for_collection / franchise_repository.list_addons_for_franchise)
    can offer the exact same filters against a differently-scoped base query, with zero
    duplicated clause-building logic to drift out of sync."""
    if search:
        # A bare IGDB id ("12345", or an "igdb:12345" paste) also matches the
        # game's igdb_id — the local fallback for a game removed from IGDB,
        # where the live IGDB lookup has nothing to return. The name match
        # stays as an OR so a game whose title literally contains the digits
        # still surfaces too.
        id_match = _IGDB_ID_SEARCH_PATTERN.match(search.strip())
        if id_match:
            igdb_id = int(id_match.group(1))
            stmt = stmt.where(or_(Game.igdb_id == igdb_id, name_matches(Game, str(igdb_id))))
        else:
            # Split into words and require each word to appear (in any order) — so
            # "Wild Breath" finds "Breath of the Wild", not just exact substrings.
            # Each word matches by search key (see name_matches): "gta 6" finds
            # Grand Theft Auto VI through its "GTA 6" alternative name, and
            # "gtav" finds "GTA V".
            for word in search.split():
                if word:
                    stmt = stmt.where(name_matches(Game, word))
    if platform_ids:
        # The platform of the user's *owned/wishlisted copy* (library_items), not
        # game_platforms — IGDB's full list of platforms a game was ever released on.
        clause = _match_values(
            lambda ids: exists().where(LibraryItem.game_id == Game.id, LibraryItem.platform_id.in_(ids)),
            platform_ids,
            platform_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, platform_exclude))
    if tag_ids:
        clause = _match_values(
            lambda ids: exists().where(GameTag.game_id == Game.id, GameTag.tag_id.in_(ids)),
            tag_ids,
            tag_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, tag_exclude))
    if genre_ids:
        clause = _match_values(
            lambda ids: exists().where(GameGenre.game_id == Game.id, GameGenre.genre_id.in_(ids)),
            genre_ids,
            genre_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, genre_exclude))
    if game_modes:
        clause = _match_values(_game_modes_clause, game_modes, game_mode_match_all)
        stmt = stmt.where(_maybe_negate(clause, game_mode_exclude))
    if categories:
        # No "match all" here: a game has exactly one category, so "all of two" could never
        # match. No need to also validate against _BROWSABLE_CATEGORIES here — list_top_level_games'
        # own base .where() already restricts every row to that set (or NULL) before this
        # runs, so an out-of-range value here would just AND down to zero rows rather than
        # leaking a non-browsable category. The addons queries have no such base restriction,
        # but addons are never browsable-category anyway, so the same reasoning holds.
        stmt = stmt.where(_maybe_negate(Game.category.in_(categories), category_exclude))
    if collection_ids:
        clause = _match_values(
            lambda ids: exists().where(GameCollection.game_id == Game.id, GameCollection.collection_id.in_(ids)),
            collection_ids,
            collection_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, collection_exclude))
    if franchise_ids:
        clause = _match_values(
            lambda ids: exists().where(GameFranchise.game_id == Game.id, GameFranchise.franchise_id.in_(ids)),
            franchise_ids,
            franchise_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, franchise_exclude))
    if formats:
        # Same "does this game have *any* library copy matching" shape as platform_ids above
        # — an independent exists() subquery, not correlated to the platform/storefront
        # filters' own matched row.
        clause = _match_values(
            lambda values: exists().where(LibraryItem.game_id == Game.id, LibraryItem.format.in_(values)),
            formats,
            format_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, format_exclude))
    if storefronts:
        clause = _match_values(
            lambda values: exists().where(LibraryItem.game_id == Game.id, LibraryItem.digital_storefront.in_(values)),
            storefronts,
            storefront_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, storefront_exclude))
    if purchased_from:
        clause = _match_values(
            lambda values: _copy_text_clause(LibraryItem.purchased_from, values),
            purchased_from,
            purchased_from_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, purchased_from_exclude))
    if locations:
        clause = _match_values(
            lambda values: _copy_text_clause(LibraryItem.location, values),
            locations,
            location_match_all,
        )
        stmt = stmt.where(_maybe_negate(clause, location_exclude))
    if play_statuses:
        clause = _match_values(_play_status_clause, play_statuses, play_status_match_all)
        stmt = stmt.where(_maybe_negate(clause, play_status_exclude))
    if steelbook_only:
        # A plain presence check, unlike the list-based filters above — no Exclude toggle,
        # since "not a Steelbook" isn't a meaningful thing to filter for on its own. A copy
        # that came with a standard case and a separate Steelbook counts.
        stmt = stmt.where(
            exists().where(LibraryItem.game_id == Game.id, LibraryItem.case_type != CaseType.STANDARD)
        )
    if conditions:
        clause = _match_values(_condition_clause, conditions, condition_match_all)
        stmt = stmt.where(_maybe_negate(clause, condition_exclude))
    if whereabouts:
        clause = _match_values(_whereabouts_clause, whereabouts, whereabouts_match_all)
        stmt = stmt.where(_maybe_negate(clause, whereabouts_exclude))
    if unlinked_only:
        stmt = stmt.where(Game.igdb_id.is_(None))
    if hide_with_cover_art:
        stmt = stmt.where(Game.cover_url.is_(None))
    if platform_scopes:
        # Shares the Platforms filter's Exclude/All toggles: it's the same field in the dialog,
        # just able to tell PC storefronts apart. Like platform_ids, an add-on's copy can meet it.
        clause = _match_values(_platform_scope_clause, platform_scopes, platform_match_all)
        stmt = stmt.where(_maybe_negate(clause, platform_exclude))
    # The rest describe the game itself (when it came out, how it plays, how long it is, how
    # it's rated), so they stay on the listed game: an add-on's own release date or rating
    # shouldn't decide whether its base game is listed.
    if release_statuses:
        # No "match all": a game is either out or not.
        stmt = stmt.where(_release_status_clause(release_statuses))
    if release_year_from is not None:
        stmt = stmt.where(Game.first_release_date >= _year_start(release_year_from))
    if release_year_to is not None:
        stmt = stmt.where(Game.first_release_date < _year_start(release_year_to + 1))
    # The IGDB-backed columns below are NULL when IGDB has no data, and a NULL never satisfies
    # a comparison — so each of these filters only keeps games IGDB actually knows about.
    # time_to_beat_min/max are hours; time_to_beat_main is stored in seconds.
    if local_players_min is not None:
        stmt = stmt.where(
            func.coalesce(Game.local_players_override, Game.local_players, Game.local_players_fallback)
            >= local_players_min
        )
    if online_multiplayer_only:
        stmt = stmt.where(Game.online_multiplayer.is_(True))
    if coop_only:
        stmt = stmt.where(Game.coop.is_(True))
    if time_to_beat_min is not None:
        stmt = stmt.where(Game.time_to_beat_main >= time_to_beat_min * 3600)
    if time_to_beat_max is not None:
        stmt = stmt.where(Game.time_to_beat_main < time_to_beat_max * 3600)
    if rating_min is not None:
        stmt = stmt.where(Game.igdb_rating >= rating_min)
    return stmt.order_by(*_order_by_for_sort(sort))


def list_top_level_games(
    db: Session,
    search: str | None = None,
    platform_ids: list[int] | None = None,
    platform_exclude: bool = False,
    platform_match_all: bool = False,
    tag_ids: list[int] | None = None,
    tag_exclude: bool = False,
    tag_match_all: bool = False,
    genre_ids: list[int] | None = None,
    genre_exclude: bool = False,
    genre_match_all: bool = False,
    game_modes: list[str] | None = None,
    game_mode_exclude: bool = False,
    game_mode_match_all: bool = False,
    collection_ids: list[int] | None = None,
    collection_exclude: bool = False,
    collection_match_all: bool = False,
    franchise_ids: list[int] | None = None,
    franchise_exclude: bool = False,
    franchise_match_all: bool = False,
    categories: list[GameCategory] | None = None,
    category_exclude: bool = False,
    formats: list[MediaFormat] | None = None,
    format_exclude: bool = False,
    format_match_all: bool = False,
    storefronts: list[str] | None = None,
    storefront_exclude: bool = False,
    storefront_match_all: bool = False,
    play_statuses: list[PlayStatus] | None = None,
    play_status_exclude: bool = False,
    play_status_match_all: bool = False,
    steelbook_only: bool = False,
    purchased_from: list[str] | None = None,
    purchased_from_exclude: bool = False,
    purchased_from_match_all: bool = False,
    locations: list[str] | None = None,
    location_exclude: bool = False,
    location_match_all: bool = False,
    conditions: list[CopyCondition] | None = None,
    condition_exclude: bool = False,
    condition_match_all: bool = False,
    whereabouts: list[Whereabouts] | None = None,
    whereabouts_exclude: bool = False,
    whereabouts_match_all: bool = False,
    unlinked_only: bool = False,
    hide_with_cover_art: bool = False,
    platform_scopes: list[str] | None = None,
    release_statuses: list[ReleaseStatus] | None = None,
    release_year_from: int | None = None,
    release_year_to: int | None = None,
    local_players_min: int | None = None,
    online_multiplayer_only: bool = False,
    coop_only: bool = False,
    time_to_beat_min: int | None = None,
    time_to_beat_max: int | None = None,
    rating_min: int | None = None,
    sort: GameSortOption = GameSortOption.NAME_ASC,
    required_collection_id: int | None = None,
    required_franchise_id: int | None = None,
    required_platform_id: int | None = None,
    required_platform_format: MediaFormat | None = None,
    required_platform_storefront: str | None = None,
) -> list[GameWithStatus]:
    stmt = select(
        Game,
        _owned_exists(Game.id),
        _wishlisted_exists(Game.id),
        _play_status_subquery(Game.id),
        _rating_subquery(Game.id),
        # The Date Added sort's effective date, carried so the list response can
        # expose it (GameSummaryResponse.date_added) — the same expression the
        # DATE_ADDED_* sort orders by, so the Timeline groups by exactly the
        # value the sort uses. No extra query: this is the same select the sort
        # already evaluates.
        _effective_date_added_epoch(),
    ).where(Game.parent_game_id.is_(None), _is_browsable_game(Game.category))
    # Always-applied AND-scope, independent of the user-editable collection_ids/franchise_ids
    # OR-filter above/below — this is what lets a Collection/Series detail page hard-scope to
    # "games in *this* collection" while still letting the Series/Collections filter field
    # narrow further on top, rather than the two colliding into one OR-list.
    if required_collection_id is not None:
        stmt = stmt.where(
            exists().where(GameCollection.game_id == Game.id, GameCollection.collection_id == required_collection_id)
        )
    if required_franchise_id is not None:
        stmt = stmt.where(
            exists().where(GameFranchise.game_id == Game.id, GameFranchise.franchise_id == required_franchise_id)
        )
    # A Platform page: games with a library copy on this platform (the same "your copy" rule
    # as the platform_ids filter, not IGDB's game_platforms release list) — for a PC storefront
    # card, only copies in that format/storefront.
    if required_platform_id is not None:
        stmt = stmt.where(
            platform_copy_exists(
                Game.id, required_platform_id, required_platform_format, required_platform_storefront
            )
        )
    stmt = _apply_optional_game_filters(
        stmt,
        search=search,
        platform_ids=platform_ids,
        platform_exclude=platform_exclude,
        platform_match_all=platform_match_all,
        tag_ids=tag_ids,
        tag_exclude=tag_exclude,
        tag_match_all=tag_match_all,
        genre_ids=genre_ids,
        genre_exclude=genre_exclude,
        genre_match_all=genre_match_all,
        game_modes=game_modes,
        game_mode_exclude=game_mode_exclude,
        game_mode_match_all=game_mode_match_all,
        collection_ids=collection_ids,
        collection_exclude=collection_exclude,
        collection_match_all=collection_match_all,
        franchise_ids=franchise_ids,
        franchise_exclude=franchise_exclude,
        franchise_match_all=franchise_match_all,
        categories=categories,
        category_exclude=category_exclude,
        formats=formats,
        format_exclude=format_exclude,
        format_match_all=format_match_all,
        storefronts=storefronts,
        storefront_exclude=storefront_exclude,
        storefront_match_all=storefront_match_all,
        play_statuses=play_statuses,
        play_status_exclude=play_status_exclude,
        play_status_match_all=play_status_match_all,
        steelbook_only=steelbook_only,
        purchased_from=purchased_from,
        purchased_from_exclude=purchased_from_exclude,
        purchased_from_match_all=purchased_from_match_all,
        locations=locations,
        location_exclude=location_exclude,
        location_match_all=location_match_all,
        conditions=conditions,
        condition_exclude=condition_exclude,
        condition_match_all=condition_match_all,
        whereabouts=whereabouts,
        whereabouts_exclude=whereabouts_exclude,
        whereabouts_match_all=whereabouts_match_all,
        unlinked_only=unlinked_only,
        hide_with_cover_art=hide_with_cover_art,
        platform_scopes=platform_scopes,
        release_statuses=release_statuses,
        release_year_from=release_year_from,
        release_year_to=release_year_to,
        local_players_min=local_players_min,
        online_multiplayer_only=online_multiplayer_only,
        coop_only=coop_only,
        time_to_beat_min=time_to_beat_min,
        time_to_beat_max=time_to_beat_max,
        rating_min=rating_min,
        sort=sort,
    )
    return [_row_to_game_with_status(row) for row in db.execute(stmt)]


def _get_game_options() -> tuple[Any, ...]:
    # selectinload (separate SELECT...IN queries), not joinedload, for the one-to-many/
    # many-to-many richness relations — joining all of them in a single query would
    # multiply the one Game row by the cross product of every related row. joinedload is
    # still right for to-one relations, including the ones nested inside a selectinload
    # (parent_game here; genre/company/franchise/collection/platform within each
    # junction row below).
    return (
        joinedload(Game.parent_game),
        joinedload(Game.display_parent_game),
        selectinload(Game.genres).joinedload(GameGenre.genre),
        selectinload(Game.companies).joinedload(GameCompany.company),
        selectinload(Game.franchises).joinedload(GameFranchise.franchise),
        selectinload(Game.collections).joinedload(GameCollection.collection),
        selectinload(Game.platforms).joinedload(GamePlatform.platform),
        selectinload(Game.screenshots),
        selectinload(Game.artworks),
        selectinload(Game.videos),
        selectinload(Game.release_dates).joinedload(ReleaseDate.platform),
        selectinload(Game.alternative_names),
    )


def get_game(db: Session, game_id: int) -> GameWithStatus | None:
    stmt = (
        select(
            Game,
            _owned_exists(Game.id),
            _wishlisted_exists(Game.id),
            _play_status_subquery(Game.id),
            _rating_subquery(Game.id),
        )
        .options(*_get_game_options())
        .where(Game.id == game_id)
    )
    row = db.execute(stmt).first()
    if row is None:
        return None
    return _row_to_game_with_status(row)


def get_game_by_uuid(db: Session, game_uuid: str) -> GameWithStatus | None:
    stmt = (
        select(
            Game,
            _owned_exists(Game.id),
            _wishlisted_exists(Game.id),
            _play_status_subquery(Game.id),
            _rating_subquery(Game.id),
        )
        .options(*_get_game_options())
        .where(Game.uuid == game_uuid)
    )
    row = db.execute(stmt).first()
    return _row_to_game_with_status(row) if row else None


def get_game_by_slug(db: Session, slug: str) -> GameWithStatus | None:
    stmt = (
        select(
            Game,
            _owned_exists(Game.id),
            _wishlisted_exists(Game.id),
            _play_status_subquery(Game.id),
            _rating_subquery(Game.id),
        )
        .options(*_get_game_options())
        .where(Game.slug == slug)
    )
    row = db.execute(stmt).first()
    return _row_to_game_with_status(row) if row else None


def get_game_by_igdb_id(db: Session, igdb_id: int) -> Game | None:
    return db.scalars(select(Game).where(Game.igdb_id == igdb_id)).first()


def games_by_igdb_ids(db: Session, igdb_ids: list[int]) -> dict[int, Game]:
    if not igdb_ids:
        return {}
    return {game.igdb_id: game for game in db.scalars(select(Game).where(Game.igdb_id.in_(igdb_ids)))}


def list_igdb_linked_games(db: Session) -> list[tuple[int, str]]:
    """(id, name) pairs for every game with an igdb_id — the set a bulk resync job (see
    app/services/resync_collections_job.py) iterates. Manually-added games have no igdb_id
    to resync from (see game_service.resync_game) and are excluded."""
    stmt = select(Game.id, Game.name).where(Game.igdb_id.is_not(None)).order_by(Game.id)
    return [(row[0], row[1]) for row in db.execute(stmt)]


# IGDB's platform id for PC (Microsoft Windows): the games worth looking up on PCGamingWiki.
PC_IGDB_PLATFORM_ID = 6


@dataclass(frozen=True)
class GameMissingLocalPlayers:
    id: int
    name: str
    steam_app_id: int | None
    on_pc: bool


def list_games_missing_local_players(db: Session, *, include_filled: bool = False) -> list[GameMissingLocalPlayers]:
    """Owned or wishlisted top-level games with no local player count from IGDB or by hand —
    what the players fill job (app/services/players_fill_jobs.py) looks up elsewhere; the ones
    it already filled in only with include_filled. The Steam AppID comes from the Steam
    library/wishlist match, when there is one."""
    steam_app_id = func.coalesce(
        select(SteamLibraryEntry.steam_app_id).where(SteamLibraryEntry.game_id == Game.id).limit(1).scalar_subquery(),
        select(SteamWishlistEntry.steam_app_id).where(SteamWishlistEntry.game_id == Game.id).limit(1).scalar_subquery(),
    )
    on_pc = exists().where(
        GamePlatform.game_id == Game.id,
        GamePlatform.platform_id == Platform.id,
        Platform.igdb_id == PC_IGDB_PLATFORM_ID,
    )
    stmt = (
        select(Game.id, Game.name, steam_app_id, on_pc)
        .where(
            Game.parent_game_id.is_(None),
            Game.local_players.is_(None),
            Game.local_players_override.is_(None),
            exists().where(LibraryItem.game_id == Game.id),
        )
        .order_by(Game.id)
    )
    if not include_filled:
        stmt = stmt.where(Game.local_players_fallback.is_(None))
    return [GameMissingLocalPlayers(*row) for row in db.execute(stmt)]


def alternative_names_by_game(db: Session, game_ids: list[int]) -> dict[int, list[str]]:
    """IGDB's alternative names for each game, in id order."""
    names: dict[int, list[str]] = {}
    if not game_ids:
        return names
    stmt = (
        select(GameAlternativeName.game_id, GameAlternativeName.name)
        .where(GameAlternativeName.game_id.in_(game_ids))
        .order_by(GameAlternativeName.id)
    )
    for game_id, name in db.execute(stmt):
        names.setdefault(game_id, []).append(name)
    return names


def set_local_players_fallback(db: Session, game_id: int, local_players: int | None, source: str | None) -> None:
    db.execute(
        update(Game)
        .where(Game.id == game_id)
        .values(local_players_fallback=local_players, local_players_fallback_source=source)
    )


def list_addons(db: Session, parent_game_id: int) -> list[GameWithStatus]:
    stmt = (
        select(
            Game,
            _owned_exists(Game.id),
            _wishlisted_exists(Game.id),
            _play_status_subquery(Game.id),
            _rating_subquery(Game.id),
        )
        # A Toys-to-Life pack has its own page; its IGDB add-on row stays hidden.
        .where(Game.parent_game_id == parent_game_id, ~toys_to_life_repository.is_toy_pack(Game.igdb_id))
        .order_by(Game.name)
    )
    return [_row_to_game_with_status(row) for row in db.execute(stmt)]


def create_manual_game(db: Session, **fields: Any) -> Game:
    """A game with no igdb_id — added by hand rather than imported, so there's nothing to
    resync against. See app/services/manual_game_service.py."""
    game = Game(**fields)
    db.add(game)
    db.flush()
    return game


def update_manual_game(db: Session, game: Game, **fields: Any) -> Game:
    for key, value in fields.items():
        setattr(game, key, value)
    db.flush()
    return game


def upsert_game_from_igdb(db: Session, igdb_id: int, auto_discovered: bool = False, **fields: Any) -> Game:
    # auto_discovered is a real param, not folded into **fields, deliberately: it must only
    # ever be set at insert time (see Game.auto_discovered's comment) — if it were just
    # another key in fields, a plain resync of an already-graduated (or still-undiscovered)
    # game would blindly overwrite its flag on every call instead of leaving it alone.
    game = get_game_by_igdb_id(db, igdb_id)
    if game is None:
        game = Game(igdb_id=igdb_id, auto_discovered=auto_discovered)
        db.add(game)

    for key, value in fields.items():
        setattr(game, key, value)
    # IGDB has a count now: one filled in from another source while it had none would only
    # linger unused (the Players filter takes IGDB's first), so it goes.
    if fields.get("local_players") is not None:
        game.local_players_fallback = None
        game.local_players_fallback_source = None

    db.flush()
    return game


def game_has_progress(db: Session, game_id: int) -> bool:
    return bool(db.scalar(select(exists().where(GameProgress.game_id == game_id))))


def merge_game(db: Session, source: Game, target: Game) -> None:
    """Re-points every user-data row (library status, progress, play sessions, notes,
    tags) and any addon children from `source` onto `target`, then deletes `source`.

    Originally written for Link-to-IGDB's addon-parent flow, where the freshly-imported
    `target` row is always one `import_game_from_igdb` just created (so it starts with zero
    rows in any of these tables). The duplicate-merge flow (merging a stale custom entry
    into a pre-existing IGDB-linked row) reuses this against a `target` that may already
    have data, which only matters for two tables here:
      - `GameTag` has a composite (game_id, tag_id) primary key, so a source row for a tag
        the target already has would violate it on a blind reassignment — deduped below by
        dropping those source rows first (lossless: target already carries that tag).
      - `GameProgress` is unique per game_id, so if both source and target already have a
        row this would violate that constraint. Unlike GameTag there's no lossless way to
        reconcile two real progress records automatically, so the caller must check
        `game_has_progress` on both sides and refuse the merge beforehand — not handled
        here.
    """
    dup_tag_ids = select(GameTag.tag_id).where(GameTag.game_id == target.id)
    db.execute(delete(GameTag).where(GameTag.game_id == source.id, GameTag.tag_id.in_(dup_tag_ids)))

    db.execute(update(LibraryItem).where(LibraryItem.game_id == source.id).values(game_id=target.id))
    db.execute(update(GameProgress).where(GameProgress.game_id == source.id).values(game_id=target.id))
    db.execute(update(PlaySession).where(PlaySession.game_id == source.id).values(game_id=target.id))
    db.execute(update(Note).where(Note.game_id == source.id).values(game_id=target.id))
    db.execute(update(GameGuide).where(GameGuide.game_id == source.id).values(game_id=target.id))
    db.execute(update(GameTag).where(GameTag.game_id == source.id).values(game_id=target.id))
    db.execute(update(Game).where(Game.parent_game_id == source.id).values(parent_game_id=target.id))
    # Display-only links follow the same way: a game shown under the source (a
    # standalone spinoff, a mod) is shown under the target after the merge.
    db.execute(
        update(Game).where(Game.display_parent_game_id == source.id).values(display_parent_game_id=target.id)
    )
    # A store-sync match follows the game: several entries may point at one game
    # (Epic's per-platform listings of a single title), so every source entry
    # moves to the target — Epic, Steam (owned and wishlist), GOG (owned and
    # wishlist) and Playnite alike. All six are match caches with a nullable
    # game_id (null = not yet matched), so a blind re-point is safe: no unique
    # constraint on game_id anywhere here, unlike GameTag/GameProgress above.
    db.execute(
        update(EpicLibraryEntry).where(EpicLibraryEntry.game_id == source.id).values(game_id=target.id)
    )
    db.execute(
        update(SteamLibraryEntry).where(SteamLibraryEntry.game_id == source.id).values(game_id=target.id)
    )
    db.execute(
        update(SteamWishlistEntry).where(SteamWishlistEntry.game_id == source.id).values(game_id=target.id)
    )
    db.execute(
        update(GogLibraryEntry).where(GogLibraryEntry.game_id == source.id).values(game_id=target.id)
    )
    db.execute(
        update(GogWishlistEntry).where(GogWishlistEntry.game_id == source.id).values(game_id=target.id)
    )
    db.execute(
        update(PlayniteLibraryEntry).where(PlayniteLibraryEntry.game_id == source.id).values(game_id=target.id)
    )
    db.delete(source)
    db.flush()


def image_urls(db: Session, game_ids: list[int]) -> list[str]:
    """Every cover, screenshot and artwork address these games use, for the caller to pass to
    upload_service.delete_if_local_upload once the rows are gone or replaced (that skips
    anything that isn't one of our own uploads, such as IGDB's images)."""
    if not game_ids:
        return []
    covers = db.scalars(select(Game.cover_url).where(Game.id.in_(game_ids), Game.cover_url.is_not(None)))
    screenshots = db.scalars(select(Screenshot.url).where(Screenshot.game_id.in_(game_ids)))
    artworks = db.scalars(select(Artwork.url).where(Artwork.game_id.in_(game_ids)))
    return [url for url in (*covers, *screenshots, *artworks) if url]


def addon_ids(db: Session, game_id: int) -> list[int]:
    return list(db.scalars(select(Game.id).where(Game.parent_game_id == game_id)))


def delete_game_with_addons(db: Session, game: Game) -> list[str]:
    """Deletes the game, its addons, and every row that hangs off either: library_items
    (and their rom_files), game_progress, play_sessions, notes, game_tags, plus the
    catalog-richness tables populated at import/resync time (genres/companies/franchises/
    collections/platforms/screenshots/artworks/videos/release_dates/alternative names).

    Returns the stored filenames of every deleted ROM and its save states/in-game save, for
    the caller to remove from disk (rom_service.delete_files) once its transaction commits."""
    game_ids = [game.id, *addon_ids(db, game.id)]

    item_ids = select(LibraryItem.id).where(LibraryItem.game_id.in_(game_ids))
    rom_ids = select(RomFile.id).where(RomFile.library_item_id.in_(item_ids))
    rom_filenames: list[str] = []
    for stored, sram in db.execute(
        select(RomFile.stored_filename, RomFile.sram_stored_filename).where(RomFile.id.in_(rom_ids))
    ):
        rom_filenames.extend(f for f in (stored, sram) if f)
    for stored, screenshot in db.execute(
        select(RomSaveState.stored_filename, RomSaveState.screenshot_filename).where(
            RomSaveState.rom_file_id.in_(rom_ids)
        )
    ):
        rom_filenames.extend(f for f in (stored, screenshot) if f)
    db.execute(delete(RomSaveState).where(RomSaveState.rom_file_id.in_(rom_ids)))
    db.execute(delete(RomFile).where(RomFile.library_item_id.in_(item_ids)))
    db.execute(delete(LibraryItem).where(LibraryItem.game_id.in_(game_ids)))
    db.execute(delete(GameProgress).where(GameProgress.game_id.in_(game_ids)))
    db.execute(delete(PlaySession).where(PlaySession.game_id.in_(game_ids)))
    db.execute(delete(Note).where(Note.game_id.in_(game_ids)))
    guide_files = [
        name
        for stored, rendered in db.execute(
            select(GameGuide.stored_filename, GameGuide.rendered_filename).where(GameGuide.game_id.in_(game_ids))
        )
        for name in (stored, rendered)
        if name
    ]
    guide_service.delete_files_after_commit(db, guide_files)
    db.execute(delete(GameGuide).where(GameGuide.game_id.in_(game_ids)))
    db.execute(delete(GameTag).where(GameTag.game_id.in_(game_ids)))
    db.execute(delete(GameGenre).where(GameGenre.game_id.in_(game_ids)))
    db.execute(delete(GamePlatform).where(GamePlatform.game_id.in_(game_ids)))
    db.execute(delete(GameCompany).where(GameCompany.game_id.in_(game_ids)))
    db.execute(delete(GameFranchise).where(GameFranchise.game_id.in_(game_ids)))
    db.execute(delete(GameCollection).where(GameCollection.game_id.in_(game_ids)))
    db.execute(delete(Screenshot).where(Screenshot.game_id.in_(game_ids)))
    db.execute(delete(Artwork).where(Artwork.game_id.in_(game_ids)))
    db.execute(delete(GameVideo).where(GameVideo.game_id.in_(game_ids)))
    db.execute(delete(ReleaseDate).where(ReleaseDate.game_id.in_(game_ids)))
    db.execute(delete(GameAlternativeName).where(GameAlternativeName.game_id.in_(game_ids)))
    # A store-sync match is lost, not deleted: the entry stays for the next Import
    # to re-match (its ignores and relinks live on the entry, not the game).
    # Same treatment for every store entry type — Epic, Steam (owned and
    # wishlist), GOG (owned and wishlist) and Playnite — so no entry keeps a
    # game_id pointing at a deleted row and then treats that stale link as a
    # user-chosen custom link the next import refuses to re-match. game_ids covers
    # the game's addons too, so entries matched to an addon are unlinked as well.
    db.execute(update(EpicLibraryEntry).where(EpicLibraryEntry.game_id.in_(game_ids)).values(game_id=None))
    db.execute(update(SteamLibraryEntry).where(SteamLibraryEntry.game_id.in_(game_ids)).values(game_id=None))
    db.execute(update(SteamWishlistEntry).where(SteamWishlistEntry.game_id.in_(game_ids)).values(game_id=None))
    db.execute(update(GogLibraryEntry).where(GogLibraryEntry.game_id.in_(game_ids)).values(game_id=None))
    db.execute(update(GogWishlistEntry).where(GogWishlistEntry.game_id.in_(game_ids)).values(game_id=None))
    db.execute(update(PlayniteLibraryEntry).where(PlayniteLibraryEntry.game_id.in_(game_ids)).values(game_id=None))
    # Display-only links are unlinked the same way: a game shown under a deleted
    # game loses its display parent instead of pointing at a deleted row.
    db.execute(update(Game).where(Game.display_parent_game_id.in_(game_ids)).values(display_parent_game_id=None))
    db.execute(delete(Game).where(Game.id.in_(game_ids)))
    return rom_filenames


MEDIA_TYPE_COVER_ART = "cover_art"
MEDIA_TYPE_SCREENSHOT = "screenshot"
MEDIA_TYPE_ARTWORK = "artwork"
MEDIA_TYPE_VIDEO = "video"


def list_display_mode_slides(
    db: Session,
    limit: int = 200,
    include_hidden: bool = False,
    include_wishlisted: bool = False,
    media_types: set[str] | None = None,
) -> list[tuple[int, str, str, str]]:
    """Random sample of (game id, name, media type, media URL) for the Display Mode
    slideshow. By default only owned, non-hidden games; the flags opt hidden and/or
    wishlisted games back in. media_types selects which media kinds to include
    ("cover_art", "screenshot", "artwork", "video"); defaults to cover art only.
    Videos are YouTube embeds built from the stored video id. Shuffled in Python
    (DB-agnostic) so each fetch is a fresh random order."""
    if media_types is None:
        media_types = {MEDIA_TYPE_COVER_ART}
    media_types = set(media_types)
    if not media_types:
        return []

    ownership = _owned_exists(Game.id)
    if include_wishlisted:
        ownership = or_(ownership, _wishlisted_exists(Game.id))
    filters = [ownership]
    if not include_hidden:
        filters.append(Game.hide_from_public.is_(False))
    games = db.query(Game.id, Game.name, Game.cover_url).filter(*filters).all()
    if not games:
        return []

    names = {game_id: name for game_id, name, _ in games}
    game_ids = list(names.keys())
    slides: list[tuple[int, str, str, str]] = []

    if MEDIA_TYPE_COVER_ART in media_types:
        slides.extend(
            (game_id, name, MEDIA_TYPE_COVER_ART, cover_url)
            for game_id, name, cover_url in games
            if cover_url
        )
    if MEDIA_TYPE_SCREENSHOT in media_types:
        for game_id, url in (
            db.query(Screenshot.game_id, Screenshot.url)
            .filter(Screenshot.game_id.in_(game_ids))
            .all()
        ):
            if url:
                slides.append((game_id, names[game_id], MEDIA_TYPE_SCREENSHOT, url))
    if MEDIA_TYPE_ARTWORK in media_types:
        for game_id, url in (
            db.query(Artwork.game_id, Artwork.url)
            .filter(Artwork.game_id.in_(game_ids))
            .all()
        ):
            if url:
                slides.append((game_id, names[game_id], MEDIA_TYPE_ARTWORK, url))
    if MEDIA_TYPE_VIDEO in media_types:
        for game_id, video_id in (
            db.query(GameVideo.game_id, GameVideo.video_id)
            .filter(GameVideo.game_id.in_(game_ids))
            .all()
        ):
            if video_id:
                slides.append(
                    (
                        game_id,
                        names[game_id],
                        MEDIA_TYPE_VIDEO,
                        f"https://www.youtube.com/embed/{video_id}"
                        "?autoplay=1&mute=1&rel=0",
                    )
                )

    random.shuffle(slides)
    return slides[:limit]


def list_distinct_game_modes(db: Session) -> list[str]:
    """Every IGDB game-mode name recorded on any game, sorted — feeds the Game Modes filter
    options in the Games list toolbar. Flattened in Python: SQLite has no clean distinct-over-
    JSON-list primitive, and a ~10k-row library makes a full scan trivially cheap."""
    rows = db.execute(select(Game.game_modes).where(Game.game_modes.is_not(None))).scalars().all()
    modes: set[str] = set()
    for row in rows:
        if row:
            modes.update(row)
    return sorted(modes)
