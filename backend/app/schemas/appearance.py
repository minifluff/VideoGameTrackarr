from pydantic import Field

from app.schemas.base import CamelModel


class AppearanceSettingsResponse(CamelModel):
    accent_color: str
    app_title: str
    app_icon: str
    card_size: float
    hide_hardware_menu: bool
    hide_dashboard_menu: bool
    hide_games_menu: bool
    hide_toys_to_life_menu: bool
    hide_events_menu: bool
    hide_achievements_menu: bool
    hide_insights_menu: bool
    hide_display_mode_menu: bool
    hide_public_collection_menu: bool
    hide_game_details_about: bool
    hide_game_details_tags: bool
    hide_game_details_library: bool
    hide_game_details_players: bool
    hide_game_details_addons: bool
    hide_game_details_progress: bool
    hide_game_details_guides: bool
    hide_game_details_notes: bool
    start_page: str
    menu_order: list[str]


class AppearanceSettingsUpdate(CamelModel):
    accent_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    app_title: str | None = Field(default=None, max_length=64)
    app_icon: str | None = Field(default=None, max_length=700000)
    card_size: float | None = Field(default=None, ge=0.5, le=2.0)
    hide_hardware_menu: bool | None = None
    hide_dashboard_menu: bool | None = None
    hide_games_menu: bool | None = None
    hide_toys_to_life_menu: bool | None = None
    hide_events_menu: bool | None = None
    hide_achievements_menu: bool | None = None
    hide_insights_menu: bool | None = None
    hide_display_mode_menu: bool | None = None
    hide_public_collection_menu: bool | None = None
    hide_game_details_about: bool | None = None
    hide_game_details_tags: bool | None = None
    hide_game_details_library: bool | None = None
    hide_game_details_players: bool | None = None
    hide_game_details_addons: bool | None = None
    hide_game_details_progress: bool | None = None
    hide_game_details_guides: bool | None = None
    hide_game_details_notes: bool | None = None
    start_page: str | None = Field(default=None, max_length=64)
    menu_order: list[str] | None = None
