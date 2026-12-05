"""Import every model module so they register on Base.metadata — required for Alembic
autogenerate and for the cross-module string-based relationship() references to resolve."""

from app.db.base import Base
from app.models.app_settings import AppSetting  # noqa: F401
from app.models.catalog import (  # noqa: F401
    Artwork,
    Collection,
    Company,
    CompanyRole,
    Franchise,
    Game,
    GameAlternativeName,
    GameCategory,
    GameCollection,
    GameCompany,
    GameFranchise,
    GameGenre,
    GamePlatform,
    GameVideo,
    Genre,
    IgdbReleaseRegion,
    Platform,
    Region,
    ReleaseDate,
    Screenshot,
)
from app.models.epic import EpicLibraryEntry  # noqa: F401
from app.models.events import Event, EventGame, EventNetwork, EventVideo  # noqa: F401
from app.models.gog import GogDownload, GogLibraryEntry, GogWishlistEntry  # noqa: F401
from app.models.hardware import (  # noqa: F401
    Accessory,
    AccessoryCompatibility,
    AccessoryDeviceLink,
    AccessoryType,
    Color,
    Device,
    DeviceType,
    HardwarePlatform,
    Manufacturer,
    StorageVariant,
    UserAccessory,
    UserDevice,
)
from app.models.ignored_duplicate import IgnoredDuplicateGroup  # noqa: F401
from app.models.itad import ItadPriceCache  # noqa: F401
from app.models.jobs import JobRunLog, JobSchedule  # noqa: F401
from app.models.library import (  # noqa: F401
    BiosFile,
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
    Tag,
    Whereabouts,
)
from app.models.nintendo import NintendoPriceCache  # noqa: F401
from app.models.platprices import PlatPricesCache  # noqa: F401
from app.models.steam import SteamLibraryEntry  # noqa: F401
from app.models.system import RefreshToken, User  # noqa: F401
from app.models.toys_to_life import (  # noqa: F401
    ToysToLifeCopy,
    ToysToLifeItem,
    ToysToLifeItemGame,
    ToysToLifeNote,
    ToysToLifeTag,
)

__all__ = ["Base"]
