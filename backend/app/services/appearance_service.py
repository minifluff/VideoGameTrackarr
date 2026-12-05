import json

from sqlalchemy.orm import Session

from app.models.app_settings import AppSetting

DEFAULT_ACCENT_COLOR = "#7C4DFF"
DEFAULT_APP_TITLE = "VideoGameTrackarr"
DEFAULT_APP_ICON = "🎮"
DEFAULT_CARD_SIZE = 1.0

ACCENT_KEY = "appearance.accent_color"
TITLE_KEY = "appearance.app_title"
ICON_KEY = "appearance.app_icon"
CARD_SIZE_KEY = "appearance.card_size"
HIDE_HARDWARE_KEY = "appearance.hide_hardware_menu"
HIDE_DASHBOARD_KEY = "appearance.hide_dashboard_menu"
HIDE_GAMES_KEY = "appearance.hide_games_menu"
HIDE_TOYS_TO_LIFE_KEY = "appearance.hide_toys_to_life_menu"
HIDE_EVENTS_KEY = "appearance.hide_events_menu"
HIDE_ACHIEVEMENTS_KEY = "appearance.hide_achievements_menu"
HIDE_INSIGHTS_KEY = "appearance.hide_insights_menu"
HIDE_DISPLAY_MODE_KEY = "appearance.hide_display_mode_menu"
HIDE_PUBLIC_COLLECTION_KEY = "appearance.hide_public_collection_menu"
HIDE_GAME_DETAILS_ABOUT_KEY = "game_details.hide_about"
HIDE_GAME_DETAILS_TAGS_KEY = "game_details.hide_tags"
HIDE_GAME_DETAILS_LIBRARY_KEY = "game_details.hide_library"
HIDE_GAME_DETAILS_PLAYERS_KEY = "game_details.hide_players"
HIDE_GAME_DETAILS_ADDONS_KEY = "game_details.hide_addons"
HIDE_GAME_DETAILS_PROGRESS_KEY = "game_details.hide_progress"
HIDE_GAME_DETAILS_GUIDES_KEY = "game_details.hide_guides"
HIDE_GAME_DETAILS_NOTES_KEY = "game_details.hide_notes"
START_PAGE_KEY = "appearance.start_page"
MENU_ORDER_KEY = "appearance.menu_order"

# The starting page must be a top-level destination — Settings is excluded, so a
# bad value can never strand the user on a page with no way back to Navigation.
START_PAGES = ("/", "/games", "/hardware", "/events", "/achievements", "/insights")
DEFAULT_START_PAGE = "/"


def _get_value(db: Session, key: str, default: str) -> str:
    setting = db.get(AppSetting, key)
    return setting.value if setting else default


def _set_value(db: Session, key: str, value: str) -> None:
    setting = db.get(AppSetting, key)
    if setting:
        setting.value = value
    else:
        db.add(AppSetting(key=key, value=value))
    db.commit()


def _get_menu_order(db: Session) -> list[str]:
    # Stored as a JSON array of destination paths; anything unreadable or not
    # a list of strings means "no saved order" — the menu renders its default.
    raw = _get_value(db, MENU_ORDER_KEY, "[]")
    try:
        parsed = json.loads(raw)
    except ValueError:
        return []
    if not isinstance(parsed, list):
        return []
    return [path for path in parsed if isinstance(path, str)]


def get_appearance(db: Session) -> dict[str, str | float | bool | list[str]]:
    card_size_raw = _get_value(db, CARD_SIZE_KEY, str(DEFAULT_CARD_SIZE))
    try:
        card_size = float(card_size_raw)
    except ValueError:
        card_size = DEFAULT_CARD_SIZE
    card_size = max(0.5, min(2.0, card_size))
    start_page = _get_value(db, START_PAGE_KEY, DEFAULT_START_PAGE)
    if start_page not in START_PAGES:
        start_page = DEFAULT_START_PAGE
    return {
        "accent_color": _get_value(db, ACCENT_KEY, DEFAULT_ACCENT_COLOR),
        "app_title": _get_value(db, TITLE_KEY, DEFAULT_APP_TITLE),
        "app_icon": _get_value(db, ICON_KEY, DEFAULT_APP_ICON),
        "card_size": card_size,
        "hide_hardware_menu": _get_value(db, HIDE_HARDWARE_KEY, "false") == "true",
        "hide_dashboard_menu": _get_value(db, HIDE_DASHBOARD_KEY, "false") == "true",
        "hide_games_menu": _get_value(db, HIDE_GAMES_KEY, "false") == "true",
        "hide_toys_to_life_menu": _get_value(db, HIDE_TOYS_TO_LIFE_KEY, "false") == "true",
        "hide_events_menu": _get_value(db, HIDE_EVENTS_KEY, "false") == "true",
        "hide_achievements_menu": _get_value(db, HIDE_ACHIEVEMENTS_KEY, "false") == "true",
        "hide_insights_menu": _get_value(db, HIDE_INSIGHTS_KEY, "false") == "true",
        "hide_display_mode_menu": _get_value(db, HIDE_DISPLAY_MODE_KEY, "false") == "true",
        "hide_public_collection_menu": _get_value(db, HIDE_PUBLIC_COLLECTION_KEY, "false")
        == "true",
        "hide_game_details_about": _get_value(db, HIDE_GAME_DETAILS_ABOUT_KEY, "false")
        == "true",
        "hide_game_details_tags": _get_value(db, HIDE_GAME_DETAILS_TAGS_KEY, "false")
        == "true",
        "hide_game_details_library": _get_value(db, HIDE_GAME_DETAILS_LIBRARY_KEY, "false")
        == "true",
        "hide_game_details_players": _get_value(db, HIDE_GAME_DETAILS_PLAYERS_KEY, "false")
        == "true",
        "hide_game_details_addons": _get_value(db, HIDE_GAME_DETAILS_ADDONS_KEY, "false")
        == "true",
        "hide_game_details_progress": _get_value(db, HIDE_GAME_DETAILS_PROGRESS_KEY, "false")
        == "true",
        "hide_game_details_guides": _get_value(db, HIDE_GAME_DETAILS_GUIDES_KEY, "false")
        == "true",
        "hide_game_details_notes": _get_value(db, HIDE_GAME_DETAILS_NOTES_KEY, "false")
        == "true",
        "start_page": start_page,
        "menu_order": _get_menu_order(db),
    }


def update_appearance(
    db: Session,
    accent_color: str | None = None,
    app_title: str | None = None,
    app_icon: str | None = None,
    card_size: float | None = None,
    hide_hardware_menu: bool | None = None,
    hide_dashboard_menu: bool | None = None,
    hide_games_menu: bool | None = None,
    hide_toys_to_life_menu: bool | None = None,
    hide_events_menu: bool | None = None,
    hide_achievements_menu: bool | None = None,
    hide_insights_menu: bool | None = None,
    hide_display_mode_menu: bool | None = None,
    hide_public_collection_menu: bool | None = None,
    hide_game_details_about: bool | None = None,
    hide_game_details_tags: bool | None = None,
    hide_game_details_library: bool | None = None,
    hide_game_details_players: bool | None = None,
    hide_game_details_addons: bool | None = None,
    hide_game_details_progress: bool | None = None,
    hide_game_details_guides: bool | None = None,
    hide_game_details_notes: bool | None = None,
    start_page: str | None = None,
    menu_order: list[str] | None = None,
) -> dict[str, str | float | bool | list[str]]:
    if accent_color is not None:
        _set_value(db, ACCENT_KEY, accent_color)
    if app_title is not None:
        _set_value(db, TITLE_KEY, app_title.strip() or DEFAULT_APP_TITLE)
    if app_icon is not None:
        _set_value(db, ICON_KEY, app_icon)
    if card_size is not None:
        clamped = max(0.5, min(2.0, card_size))
        _set_value(db, CARD_SIZE_KEY, str(clamped))
    if hide_hardware_menu is not None:
        _set_value(db, HIDE_HARDWARE_KEY, "true" if hide_hardware_menu else "false")
    if hide_dashboard_menu is not None:
        _set_value(db, HIDE_DASHBOARD_KEY, "true" if hide_dashboard_menu else "false")
    if hide_games_menu is not None:
        _set_value(db, HIDE_GAMES_KEY, "true" if hide_games_menu else "false")
    if hide_toys_to_life_menu is not None:
        _set_value(db, HIDE_TOYS_TO_LIFE_KEY, "true" if hide_toys_to_life_menu else "false")
    if hide_events_menu is not None:
        _set_value(db, HIDE_EVENTS_KEY, "true" if hide_events_menu else "false")
    if hide_achievements_menu is not None:
        _set_value(db, HIDE_ACHIEVEMENTS_KEY, "true" if hide_achievements_menu else "false")
    if hide_insights_menu is not None:
        _set_value(db, HIDE_INSIGHTS_KEY, "true" if hide_insights_menu else "false")
    if hide_display_mode_menu is not None:
        _set_value(db, HIDE_DISPLAY_MODE_KEY, "true" if hide_display_mode_menu else "false")
    if hide_public_collection_menu is not None:
        _set_value(
            db, HIDE_PUBLIC_COLLECTION_KEY, "true" if hide_public_collection_menu else "false"
        )
    if hide_game_details_about is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_ABOUT_KEY, "true" if hide_game_details_about else "false"
        )
    if hide_game_details_tags is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_TAGS_KEY, "true" if hide_game_details_tags else "false"
        )
    if hide_game_details_library is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_LIBRARY_KEY, "true" if hide_game_details_library else "false"
        )
    if hide_game_details_players is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_PLAYERS_KEY, "true" if hide_game_details_players else "false"
        )
    if hide_game_details_addons is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_ADDONS_KEY, "true" if hide_game_details_addons else "false"
        )
    if hide_game_details_progress is not None:
        _set_value(
            db,
            HIDE_GAME_DETAILS_PROGRESS_KEY,
            "true" if hide_game_details_progress else "false",
        )
    if hide_game_details_guides is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_GUIDES_KEY, "true" if hide_game_details_guides else "false"
        )
    if hide_game_details_notes is not None:
        _set_value(
            db, HIDE_GAME_DETAILS_NOTES_KEY, "true" if hide_game_details_notes else "false"
        )
    if start_page is not None and start_page in START_PAGES:
        _set_value(db, START_PAGE_KEY, start_page)
    if menu_order is not None:
        _set_value(db, MENU_ORDER_KEY, json.dumps(menu_order))
    return get_appearance(db)
