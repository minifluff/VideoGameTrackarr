from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.schemas.appearance import AppearanceSettingsResponse, AppearanceSettingsUpdate
from app.services import appearance_service

router = APIRouter(
    prefix="/api/settings/appearance",
    tags=["settings"],
    dependencies=[Depends(get_current_user)],
)


@router.get("", response_model=AppearanceSettingsResponse)
def get_appearance(db: Session = Depends(get_db)) -> AppearanceSettingsResponse:
    settings = appearance_service.get_appearance(db)
    return AppearanceSettingsResponse(**settings)


@router.put("", response_model=AppearanceSettingsResponse)
def update_appearance(
    body: AppearanceSettingsUpdate, db: Session = Depends(get_db)
) -> AppearanceSettingsResponse:
    settings = appearance_service.update_appearance(
        db,
        accent_color=body.accent_color,
        app_title=body.app_title,
        app_icon=body.app_icon,
        card_size=body.card_size,
        hide_hardware_menu=body.hide_hardware_menu,
        hide_dashboard_menu=body.hide_dashboard_menu,
        hide_games_menu=body.hide_games_menu,
        hide_toys_to_life_menu=body.hide_toys_to_life_menu,
        hide_events_menu=body.hide_events_menu,
        hide_achievements_menu=body.hide_achievements_menu,
        hide_insights_menu=body.hide_insights_menu,
        hide_display_mode_menu=body.hide_display_mode_menu,
        hide_public_collection_menu=body.hide_public_collection_menu,
        hide_game_details_about=body.hide_game_details_about,
        hide_game_details_tags=body.hide_game_details_tags,
        hide_game_details_library=body.hide_game_details_library,
        hide_game_details_players=body.hide_game_details_players,
        hide_game_details_addons=body.hide_game_details_addons,
        hide_game_details_progress=body.hide_game_details_progress,
        hide_game_details_guides=body.hide_game_details_guides,
        hide_game_details_notes=body.hide_game_details_notes,
        start_page=body.start_page,
        menu_order=body.menu_order,
    )
    return AppearanceSettingsResponse(**settings)
