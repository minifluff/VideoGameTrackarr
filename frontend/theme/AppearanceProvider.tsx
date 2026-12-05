import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { SEED_COLOR_HEX } from "./m3Colors";
import { getAppearance, updateAppearance } from "../api/appearance";

export const DEFAULT_APP_TITLE = "VideoGameTrackarr";
export const DEFAULT_APP_ICON = "default";
export const DEFAULT_ICON_SRC = "/icon-master.svg";
export const DEFAULT_CARD_SIZE = 1.0;
export const DEFAULT_START_PAGE = "/";

// The starting page must be a top-level destination — Settings is excluded, so a
// bad value can never strand the user on a page with no way back to Navigation.
export const START_PAGES = ["/", "/games", "/hardware", "/events", "/achievements", "/insights"] as const;
export type StartPage = (typeof START_PAGES)[number];

export function isValidStartPage(value: string): value is StartPage {
  return (START_PAGES as readonly string[]).includes(value);
}

export const APP_ICON_CHOICES = [
  "default", "🎮", "🏆", "⭐", "🎯", "👾", "🕹️",
  "🎲", "🎪", "🚀", "💎", "🔥", "⚡",
] as const;

interface AppearanceContextValue {
  accentColor: string;
  setAccentColor: (hex: string) => void;
  appTitle: string;
  setAppTitle: (title: string) => void;
  appIcon: string;
  setAppIcon: (icon: string) => void;
  cardSize: number;
  setCardSize: (size: number) => void;
  hideHardwareMenu: boolean;
  setHideHardwareMenu: (hide: boolean) => void;
  hideDashboardMenu: boolean;
  setHideDashboardMenu: (hide: boolean) => void;
  hideGamesMenu: boolean;
  setHideGamesMenu: (hide: boolean) => void;
  hideToysToLifeMenu: boolean;
  setHideToysToLifeMenu: (hide: boolean) => void;
  hideEventsMenu: boolean;
  setHideEventsMenu: (hide: boolean) => void;
  hideAchievementsMenu: boolean;
  setHideAchievementsMenu: (hide: boolean) => void;
  hideInsightsMenu: boolean;
  setHideInsightsMenu: (hide: boolean) => void;
  hideDisplayModeMenu: boolean;
  setHideDisplayModeMenu: (hide: boolean) => void;
  hidePublicCollectionMenu: boolean;
  setHidePublicCollectionMenu: (hide: boolean) => void;
  hideGameDetailsAbout: boolean;
  setHideGameDetailsAbout: (hide: boolean) => void;
  hideGameDetailsTags: boolean;
  setHideGameDetailsTags: (hide: boolean) => void;
  hideGameDetailsLibrary: boolean;
  setHideGameDetailsLibrary: (hide: boolean) => void;
  hideGameDetailsPlayers: boolean;
  setHideGameDetailsPlayers: (hide: boolean) => void;
  hideGameDetailsAddons: boolean;
  setHideGameDetailsAddons: (hide: boolean) => void;
  hideGameDetailsProgress: boolean;
  setHideGameDetailsProgress: (hide: boolean) => void;
  hideGameDetailsGuides: boolean;
  setHideGameDetailsGuides: (hide: boolean) => void;
  hideGameDetailsNotes: boolean;
  setHideGameDetailsNotes: (hide: boolean) => void;
  startPage: StartPage;
  setStartPage: (page: StartPage) => void;
  menuOrder: string[];
  setMenuOrder: (order: string[]) => void;
  resetAppearance: () => void;
}

const AppearanceContext = createContext<AppearanceContextValue>({
  accentColor: SEED_COLOR_HEX,
  setAccentColor: () => {},
  appTitle: DEFAULT_APP_TITLE,
  setAppTitle: () => {},
  appIcon: DEFAULT_APP_ICON,
  setAppIcon: () => {},
  cardSize: DEFAULT_CARD_SIZE,
  setCardSize: () => {},
  hideHardwareMenu: false,
  setHideHardwareMenu: () => {},
  hideDashboardMenu: false,
  setHideDashboardMenu: () => {},
  hideGamesMenu: false,
  setHideGamesMenu: () => {},
  hideToysToLifeMenu: false,
  setHideToysToLifeMenu: () => {},
  hideEventsMenu: false,
  setHideEventsMenu: () => {},
  hideAchievementsMenu: false,
  setHideAchievementsMenu: () => {},
  hideInsightsMenu: false,
  setHideInsightsMenu: () => {},
  hideDisplayModeMenu: false,
  setHideDisplayModeMenu: () => {},
  hidePublicCollectionMenu: false,
  setHidePublicCollectionMenu: () => {},
  hideGameDetailsAbout: false,
  setHideGameDetailsAbout: () => {},
  hideGameDetailsTags: false,
  setHideGameDetailsTags: () => {},
  hideGameDetailsLibrary: false,
  setHideGameDetailsLibrary: () => {},
  hideGameDetailsPlayers: false,
  setHideGameDetailsPlayers: () => {},
  hideGameDetailsAddons: false,
  setHideGameDetailsAddons: () => {},
  hideGameDetailsProgress: false,
  setHideGameDetailsProgress: () => {},
  hideGameDetailsGuides: false,
  setHideGameDetailsGuides: () => {},
  hideGameDetailsNotes: false,
  setHideGameDetailsNotes: () => {},
  startPage: DEFAULT_START_PAGE,
  setStartPage: () => {},
  menuOrder: [],
  setMenuOrder: () => {},
  resetAppearance: () => {},
});

export const useAppearance = () => useContext(AppearanceContext);

const ACCENT_STORAGE_KEY = "vgt.accentColor";
const TITLE_STORAGE_KEY = "vgt.appTitle";
const ICON_STORAGE_KEY = "vgt.appIcon";
const CARD_SIZE_STORAGE_KEY = "vgt.cardSize";
const HIDE_HARDWARE_STORAGE_KEY = "vgt.hideHardwareMenu";
const HIDE_DASHBOARD_STORAGE_KEY = "vgt.hideDashboardMenu";
const HIDE_GAMES_STORAGE_KEY = "vgt.hideGamesMenu";
const HIDE_TOYS_TO_LIFE_STORAGE_KEY = "vgt.hideToysToLifeMenu";
const HIDE_EVENTS_STORAGE_KEY = "vgt.hideEventsMenu";
const HIDE_ACHIEVEMENTS_STORAGE_KEY = "vgt.hideAchievementsMenu";
const HIDE_INSIGHTS_STORAGE_KEY = "vgt.hideInsightsMenu";
const HIDE_DISPLAY_MODE_STORAGE_KEY = "vgt.hideDisplayModeMenu";
const HIDE_PUBLIC_COLLECTION_STORAGE_KEY = "vgt.hidePublicCollectionMenu";
const HIDE_GAME_DETAILS_ABOUT_STORAGE_KEY = "vgt.hideGameDetailsAbout";
const HIDE_GAME_DETAILS_TAGS_STORAGE_KEY = "vgt.hideGameDetailsTags";
const HIDE_GAME_DETAILS_LIBRARY_STORAGE_KEY = "vgt.hideGameDetailsLibrary";
const HIDE_GAME_DETAILS_PLAYERS_STORAGE_KEY = "vgt.hideGameDetailsPlayers";
const HIDE_GAME_DETAILS_ADDONS_STORAGE_KEY = "vgt.hideGameDetailsAddons";
const HIDE_GAME_DETAILS_PROGRESS_STORAGE_KEY = "vgt.hideGameDetailsProgress";
const HIDE_GAME_DETAILS_GUIDES_STORAGE_KEY = "vgt.hideGameDetailsGuides";
const HIDE_GAME_DETAILS_NOTES_STORAGE_KEY = "vgt.hideGameDetailsNotes";
const START_PAGE_STORAGE_KEY = "vgt.startPage";
const MENU_ORDER_STORAGE_KEY = "vgt.menuOrder";

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

function readStoredAccent(): string {
  const stored = localStorage.getItem(ACCENT_STORAGE_KEY);
  return stored && HEX_PATTERN.test(stored) ? stored : SEED_COLOR_HEX;
}

function readStoredTitle(): string {
  const stored = localStorage.getItem(TITLE_STORAGE_KEY);
  return stored && stored.trim() ? stored : DEFAULT_APP_TITLE;
}

function readStoredIcon(): string {
  const stored = localStorage.getItem(ICON_STORAGE_KEY);
  if (!stored) return DEFAULT_APP_ICON;
  // Accept preset choices, "default", or data URLs (custom uploads)
  if ((APP_ICON_CHOICES as readonly string[]).includes(stored)) return stored;
  if (stored.startsWith("data:image/")) return stored;
  return DEFAULT_APP_ICON;
}

export function isCustomIconDataUrl(icon: string): boolean {
  return icon.startsWith("data:image/");
}

export function resolveIconSrc(icon: string): string {
  if (icon === "default") return DEFAULT_ICON_SRC;
  if (isCustomIconDataUrl(icon)) return icon;
  return DEFAULT_ICON_SRC; // emoji icons use favicon only, title bar shows SVG fallback
}

function readStoredHideHardwareMenu(): boolean {
  return localStorage.getItem(HIDE_HARDWARE_STORAGE_KEY) === "true";
}

function readStoredHideMenu(key: string): boolean {
  return localStorage.getItem(key) === "true";
}

function readStoredStartPage(): StartPage {
  const stored = localStorage.getItem(START_PAGE_STORAGE_KEY);
  return stored && isValidStartPage(stored) ? stored : DEFAULT_START_PAGE;
}

function readStoredMenuOrder(): string[] {
  const stored = localStorage.getItem(MENU_ORDER_STORAGE_KEY);
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((path): path is string => typeof path === "string")
      : [];
  } catch {
    return [];
  }
}

function readStoredCardSize(): number {
  const stored = localStorage.getItem(CARD_SIZE_STORAGE_KEY);
  const parsed = stored ? parseFloat(stored) : NaN;
  return !isNaN(parsed) && parsed >= 0.5 && parsed <= 2.0 ? parsed : DEFAULT_CARD_SIZE;
}

function clampCardSize(size: number): number {
  return Math.max(0.5, Math.min(2.0, size));
}

function updateFavicon(icon: string) {
  // Remove existing favicon links
  document.querySelectorAll("link[rel='icon']").forEach((el) => el.remove());

  const link = document.createElement("link");
  link.rel = "icon";

  if (icon === "default") {
    link.type = "image/svg+xml";
    link.href = DEFAULT_ICON_SRC;
  } else if (isCustomIconDataUrl(icon)) {
    // Custom uploaded image — use directly
    link.href = icon;
  } else {
    // Emoji — render as SVG favicon
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">${icon}</text></svg>`;
    link.type = "image/svg+xml";
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
  document.head.appendChild(link);
}

function updateThemeColor(hex: string) {
  // Keep the browser chrome (Android address bar, PWA status bar) in sync with
  // the user's accent color instead of the hardcoded default.
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", hex);
}

export const AppearanceProvider = ({ children }: { children: ReactNode }) => {
  const [accentColor, setAccentColorState] = useState<string>(readStoredAccent);
  const [appTitle, setAppTitleState] = useState<string>(readStoredTitle);
  const [appIcon, setAppIconState] = useState<string>(readStoredIcon);
  const [cardSize, setCardSizeState] = useState<number>(readStoredCardSize);
  const [hideHardwareMenu, setHideHardwareMenuState] = useState<boolean>(readStoredHideHardwareMenu);
  const [hideDashboardMenu, setHideDashboardMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_DASHBOARD_STORAGE_KEY)
  );
  const [hideGamesMenu, setHideGamesMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAMES_STORAGE_KEY)
  );
  const [hideToysToLifeMenu, setHideToysToLifeMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_TOYS_TO_LIFE_STORAGE_KEY)
  );
  const [hideEventsMenu, setHideEventsMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_EVENTS_STORAGE_KEY)
  );
  const [hideAchievementsMenu, setHideAchievementsMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_ACHIEVEMENTS_STORAGE_KEY)
  );
  const [hideInsightsMenu, setHideInsightsMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_INSIGHTS_STORAGE_KEY)
  );
  const [hideDisplayModeMenu, setHideDisplayModeMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_DISPLAY_MODE_STORAGE_KEY)
  );
  const [hidePublicCollectionMenu, setHidePublicCollectionMenuState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_PUBLIC_COLLECTION_STORAGE_KEY)
  );
  const [hideGameDetailsAbout, setHideGameDetailsAboutState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_ABOUT_STORAGE_KEY)
  );
  const [hideGameDetailsTags, setHideGameDetailsTagsState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_TAGS_STORAGE_KEY)
  );
  const [hideGameDetailsLibrary, setHideGameDetailsLibraryState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_LIBRARY_STORAGE_KEY)
  );
  const [hideGameDetailsPlayers, setHideGameDetailsPlayersState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_PLAYERS_STORAGE_KEY)
  );
  const [hideGameDetailsAddons, setHideGameDetailsAddonsState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_ADDONS_STORAGE_KEY)
  );
  const [hideGameDetailsProgress, setHideGameDetailsProgressState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_PROGRESS_STORAGE_KEY)
  );
  const [hideGameDetailsGuides, setHideGameDetailsGuidesState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_GUIDES_STORAGE_KEY)
  );
  const [hideGameDetailsNotes, setHideGameDetailsNotesState] = useState<boolean>(() =>
    readStoredHideMenu(HIDE_GAME_DETAILS_NOTES_STORAGE_KEY)
  );
  const [startPage, setStartPageState] = useState<StartPage>(readStoredStartPage);
  const [menuOrder, setMenuOrderState] = useState<string[]>(readStoredMenuOrder);
  const [loadedFromServer, setLoadedFromServer] = useState(false);

  // Load from server on mount (overrides localStorage if different)
  useEffect(() => {
    getAppearance()
      .then((settings) => {
        if (HEX_PATTERN.test(settings.accentColor)) {
          setAccentColorState(settings.accentColor);
          localStorage.setItem(ACCENT_STORAGE_KEY, settings.accentColor);
        }
        if (settings.appTitle.trim()) {
          setAppTitleState(settings.appTitle);
          localStorage.setItem(TITLE_STORAGE_KEY, settings.appTitle);
        }
        if (
          (APP_ICON_CHOICES as readonly string[]).includes(settings.appIcon) ||
          settings.appIcon.startsWith("data:image/")
        ) {
          setAppIconState(settings.appIcon);
          localStorage.setItem(ICON_STORAGE_KEY, settings.appIcon);
        }
        if (typeof settings.cardSize === "number") {
          const clamped = clampCardSize(settings.cardSize);
          setCardSizeState(clamped);
          localStorage.setItem(CARD_SIZE_STORAGE_KEY, String(clamped));
        }
        if (typeof settings.hideHardwareMenu === "boolean") {
          setHideHardwareMenuState(settings.hideHardwareMenu);
          localStorage.setItem(HIDE_HARDWARE_STORAGE_KEY, String(settings.hideHardwareMenu));
        }
        if (typeof settings.hideDashboardMenu === "boolean") {
          setHideDashboardMenuState(settings.hideDashboardMenu);
          localStorage.setItem(HIDE_DASHBOARD_STORAGE_KEY, String(settings.hideDashboardMenu));
        }
        if (typeof settings.hideGamesMenu === "boolean") {
          setHideGamesMenuState(settings.hideGamesMenu);
          localStorage.setItem(HIDE_GAMES_STORAGE_KEY, String(settings.hideGamesMenu));
        }
        if (typeof settings.hideToysToLifeMenu === "boolean") {
          setHideToysToLifeMenuState(settings.hideToysToLifeMenu);
          localStorage.setItem(
            HIDE_TOYS_TO_LIFE_STORAGE_KEY,
            String(settings.hideToysToLifeMenu)
          );
        }
        if (typeof settings.hideEventsMenu === "boolean") {
          setHideEventsMenuState(settings.hideEventsMenu);
          localStorage.setItem(HIDE_EVENTS_STORAGE_KEY, String(settings.hideEventsMenu));
        }
        if (typeof settings.hideAchievementsMenu === "boolean") {
          setHideAchievementsMenuState(settings.hideAchievementsMenu);
          localStorage.setItem(
            HIDE_ACHIEVEMENTS_STORAGE_KEY,
            String(settings.hideAchievementsMenu)
          );
        }
        if (typeof settings.hideInsightsMenu === "boolean") {
          setHideInsightsMenuState(settings.hideInsightsMenu);
          localStorage.setItem(HIDE_INSIGHTS_STORAGE_KEY, String(settings.hideInsightsMenu));
        }
        if (typeof settings.hideDisplayModeMenu === "boolean") {
          setHideDisplayModeMenuState(settings.hideDisplayModeMenu);
          localStorage.setItem(
            HIDE_DISPLAY_MODE_STORAGE_KEY,
            String(settings.hideDisplayModeMenu)
          );
        }
        if (typeof settings.hidePublicCollectionMenu === "boolean") {
          setHidePublicCollectionMenuState(settings.hidePublicCollectionMenu);
          localStorage.setItem(
            HIDE_PUBLIC_COLLECTION_STORAGE_KEY,
            String(settings.hidePublicCollectionMenu)
          );
        }
        // One guard per flag: the endpoint gains these fields in the same
        // release, so an older server response simply leaves the default.
        const gameDetailsFlags = [
          {
            value: settings.hideGameDetailsAbout,
            set: setHideGameDetailsAboutState,
            key: HIDE_GAME_DETAILS_ABOUT_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsTags,
            set: setHideGameDetailsTagsState,
            key: HIDE_GAME_DETAILS_TAGS_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsLibrary,
            set: setHideGameDetailsLibraryState,
            key: HIDE_GAME_DETAILS_LIBRARY_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsPlayers,
            set: setHideGameDetailsPlayersState,
            key: HIDE_GAME_DETAILS_PLAYERS_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsAddons,
            set: setHideGameDetailsAddonsState,
            key: HIDE_GAME_DETAILS_ADDONS_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsProgress,
            set: setHideGameDetailsProgressState,
            key: HIDE_GAME_DETAILS_PROGRESS_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsGuides,
            set: setHideGameDetailsGuidesState,
            key: HIDE_GAME_DETAILS_GUIDES_STORAGE_KEY,
          },
          {
            value: settings.hideGameDetailsNotes,
            set: setHideGameDetailsNotesState,
            key: HIDE_GAME_DETAILS_NOTES_STORAGE_KEY,
          },
        ] as const;
        for (const flag of gameDetailsFlags) {
          if (typeof flag.value === "boolean") {
            flag.set(flag.value);
            localStorage.setItem(flag.key, String(flag.value));
          }
        }
        if (typeof settings.startPage === "string" && isValidStartPage(settings.startPage)) {
          setStartPageState(settings.startPage);
          localStorage.setItem(START_PAGE_STORAGE_KEY, settings.startPage);
        }
        if (Array.isArray(settings.menuOrder)) {
          const order = settings.menuOrder.filter(
            (path): path is string => typeof path === "string"
          );
          setMenuOrderState(order);
          localStorage.setItem(MENU_ORDER_STORAGE_KEY, JSON.stringify(order));
        }
        setLoadedFromServer(true);
      })
      .catch(() => {
        // Offline or not logged in — keep localStorage values
        setLoadedFromServer(true);
      });
  }, []);

  const persist = (patch: {
    accentColor?: string;
    appTitle?: string;
    appIcon?: string;
    cardSize?: number;
    hideHardwareMenu?: boolean;
    hideDashboardMenu?: boolean;
    hideGamesMenu?: boolean;
    hideToysToLifeMenu?: boolean;
    hideEventsMenu?: boolean;
    hideAchievementsMenu?: boolean;
    hideInsightsMenu?: boolean;
    hideDisplayModeMenu?: boolean;
    hidePublicCollectionMenu?: boolean;
    hideGameDetailsAbout?: boolean;
    hideGameDetailsTags?: boolean;
    hideGameDetailsLibrary?: boolean;
    hideGameDetailsPlayers?: boolean;
    hideGameDetailsAddons?: boolean;
    hideGameDetailsProgress?: boolean;
    hideGameDetailsGuides?: boolean;
    hideGameDetailsNotes?: boolean;
    startPage?: StartPage;
    menuOrder?: string[];
  }) => {
    if (!loadedFromServer) return; // don't overwrite server before we've loaded
    updateAppearance(patch).catch(() => {
      // Server save failed — localStorage already updated, will retry next change
    });
  };

  const setAccentColor = (hex: string) => {
    if (!HEX_PATTERN.test(hex)) return;
    setAccentColorState(hex);
    localStorage.setItem(ACCENT_STORAGE_KEY, hex);
    persist({ accentColor: hex });
  };

  const setAppTitle = (title: string) => {
    const trimmed = title.trim();
    const next = trimmed ? trimmed : DEFAULT_APP_TITLE;
    setAppTitleState(next);
    if (trimmed) {
      localStorage.setItem(TITLE_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(TITLE_STORAGE_KEY);
    }
    persist({ appTitle: next });
  };

  const setAppIcon = (icon: string) => {
    const isValid =
      (APP_ICON_CHOICES as readonly string[]).includes(icon) || isCustomIconDataUrl(icon);
    if (!isValid) return;
    setAppIconState(icon);
    localStorage.setItem(ICON_STORAGE_KEY, icon);
    persist({ appIcon: icon });
  };

  const setCardSize = (size: number) => {
    const clamped = clampCardSize(size);
    setCardSizeState(clamped);
    localStorage.setItem(CARD_SIZE_STORAGE_KEY, String(clamped));
    persist({ cardSize: clamped });
  };

  const setHideHardwareMenu = (hide: boolean) => {
    setHideHardwareMenuState(hide);
    localStorage.setItem(HIDE_HARDWARE_STORAGE_KEY, String(hide));
    persist({ hideHardwareMenu: hide });
  };

  const setHideDashboardMenu = (hide: boolean) => {
    setHideDashboardMenuState(hide);
    localStorage.setItem(HIDE_DASHBOARD_STORAGE_KEY, String(hide));
    persist({ hideDashboardMenu: hide });
  };

  const setHideGamesMenu = (hide: boolean) => {
    setHideGamesMenuState(hide);
    localStorage.setItem(HIDE_GAMES_STORAGE_KEY, String(hide));
    persist({ hideGamesMenu: hide });
  };

  const setHideToysToLifeMenu = (hide: boolean) => {
    setHideToysToLifeMenuState(hide);
    localStorage.setItem(HIDE_TOYS_TO_LIFE_STORAGE_KEY, String(hide));
    persist({ hideToysToLifeMenu: hide });
  };

  const setHideEventsMenu = (hide: boolean) => {
    setHideEventsMenuState(hide);
    localStorage.setItem(HIDE_EVENTS_STORAGE_KEY, String(hide));
    persist({ hideEventsMenu: hide });
  };

  const setHideAchievementsMenu = (hide: boolean) => {
    setHideAchievementsMenuState(hide);
    localStorage.setItem(HIDE_ACHIEVEMENTS_STORAGE_KEY, String(hide));
    persist({ hideAchievementsMenu: hide });
  };

  const setHideInsightsMenu = (hide: boolean) => {
    setHideInsightsMenuState(hide);
    localStorage.setItem(HIDE_INSIGHTS_STORAGE_KEY, String(hide));
    persist({ hideInsightsMenu: hide });
  };

  const setHideDisplayModeMenu = (hide: boolean) => {
    setHideDisplayModeMenuState(hide);
    localStorage.setItem(HIDE_DISPLAY_MODE_STORAGE_KEY, String(hide));
    persist({ hideDisplayModeMenu: hide });
  };

  const setHidePublicCollectionMenu = (hide: boolean) => {
    setHidePublicCollectionMenuState(hide);
    localStorage.setItem(HIDE_PUBLIC_COLLECTION_STORAGE_KEY, String(hide));
    persist({ hidePublicCollectionMenu: hide });
  };

  // One setter per Game Details section, same shape as the hide-menu setters
  // above: local state + localStorage now, server persist fire-and-forget.
  const setHideGameDetailsAbout = (hide: boolean) => {
    setHideGameDetailsAboutState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_ABOUT_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsAbout: hide });
  };

  const setHideGameDetailsTags = (hide: boolean) => {
    setHideGameDetailsTagsState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_TAGS_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsTags: hide });
  };

  const setHideGameDetailsLibrary = (hide: boolean) => {
    setHideGameDetailsLibraryState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_LIBRARY_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsLibrary: hide });
  };

  const setHideGameDetailsPlayers = (hide: boolean) => {
    setHideGameDetailsPlayersState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_PLAYERS_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsPlayers: hide });
  };

  const setHideGameDetailsAddons = (hide: boolean) => {
    setHideGameDetailsAddonsState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_ADDONS_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsAddons: hide });
  };

  const setHideGameDetailsProgress = (hide: boolean) => {
    setHideGameDetailsProgressState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_PROGRESS_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsProgress: hide });
  };

  const setHideGameDetailsGuides = (hide: boolean) => {
    setHideGameDetailsGuidesState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_GUIDES_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsGuides: hide });
  };

  const setHideGameDetailsNotes = (hide: boolean) => {
    setHideGameDetailsNotesState(hide);
    localStorage.setItem(HIDE_GAME_DETAILS_NOTES_STORAGE_KEY, String(hide));
    persist({ hideGameDetailsNotes: hide });
  };

  const setStartPage = (page: StartPage) => {
    if (!isValidStartPage(page)) return;
    setStartPageState(page);
    localStorage.setItem(START_PAGE_STORAGE_KEY, page);
    persist({ startPage: page });
  };

  const setMenuOrder = (order: string[]) => {
    setMenuOrderState(order);
    localStorage.setItem(MENU_ORDER_STORAGE_KEY, JSON.stringify(order));
    persist({ menuOrder: order });
  };

  const resetAppearance = () => {
    setAccentColorState(SEED_COLOR_HEX);
    setAppTitleState(DEFAULT_APP_TITLE);
    setAppIconState(DEFAULT_APP_ICON);
    setCardSizeState(DEFAULT_CARD_SIZE);
    setHideHardwareMenuState(false);
    setHideDashboardMenuState(false);
    setHideGamesMenuState(false);
    setHideToysToLifeMenuState(false);
    setHideEventsMenuState(false);
    setHideAchievementsMenuState(false);
    setHideInsightsMenuState(false);
    setHideDisplayModeMenuState(false);
    setHidePublicCollectionMenuState(false);
    setHideGameDetailsAboutState(false);
    setHideGameDetailsTagsState(false);
    setHideGameDetailsLibraryState(false);
    setHideGameDetailsPlayersState(false);
    setHideGameDetailsAddonsState(false);
    setHideGameDetailsProgressState(false);
    setHideGameDetailsGuidesState(false);
    setHideGameDetailsNotesState(false);
    setStartPageState(DEFAULT_START_PAGE);
    setMenuOrderState([]);
    localStorage.removeItem(ACCENT_STORAGE_KEY);
    localStorage.removeItem(TITLE_STORAGE_KEY);
    localStorage.removeItem(ICON_STORAGE_KEY);
    localStorage.removeItem(CARD_SIZE_STORAGE_KEY);
    localStorage.removeItem(HIDE_HARDWARE_STORAGE_KEY);
    localStorage.removeItem(HIDE_DASHBOARD_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAMES_STORAGE_KEY);
    localStorage.removeItem(HIDE_TOYS_TO_LIFE_STORAGE_KEY);
    localStorage.removeItem(HIDE_EVENTS_STORAGE_KEY);
    localStorage.removeItem(HIDE_ACHIEVEMENTS_STORAGE_KEY);
    localStorage.removeItem(HIDE_INSIGHTS_STORAGE_KEY);
    localStorage.removeItem(HIDE_DISPLAY_MODE_STORAGE_KEY);
    localStorage.removeItem(HIDE_PUBLIC_COLLECTION_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_ABOUT_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_TAGS_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_LIBRARY_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_PLAYERS_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_ADDONS_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_PROGRESS_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_GUIDES_STORAGE_KEY);
    localStorage.removeItem(HIDE_GAME_DETAILS_NOTES_STORAGE_KEY);
    localStorage.removeItem(START_PAGE_STORAGE_KEY);
    localStorage.removeItem(MENU_ORDER_STORAGE_KEY);
    persist({
      accentColor: SEED_COLOR_HEX,
      appTitle: DEFAULT_APP_TITLE,
      appIcon: DEFAULT_APP_ICON,
      cardSize: DEFAULT_CARD_SIZE,
      hideHardwareMenu: false,
      hideDashboardMenu: false,
      hideGamesMenu: false,
      hideToysToLifeMenu: false,
      hideEventsMenu: false,
      hideAchievementsMenu: false,
      hideInsightsMenu: false,
      hideDisplayModeMenu: false,
      hidePublicCollectionMenu: false,
      hideGameDetailsAbout: false,
      hideGameDetailsTags: false,
      hideGameDetailsLibrary: false,
      hideGameDetailsPlayers: false,
      hideGameDetailsAddons: false,
      hideGameDetailsProgress: false,
      hideGameDetailsGuides: false,
      hideGameDetailsNotes: false,
      startPage: DEFAULT_START_PAGE,
      menuOrder: [],
    });
  };

  useEffect(() => {
    document.title = appTitle;
  }, [appTitle]);

  useEffect(() => {
    updateFavicon(appIcon);
  }, [appIcon]);

  useEffect(() => {
    updateThemeColor(accentColor);
  }, [accentColor]);

  return (
    <AppearanceContext.Provider
      value={{
        accentColor,
        setAccentColor,
        appTitle,
        setAppTitle,
        appIcon,
        setAppIcon,
        cardSize,
        setCardSize,
        hideHardwareMenu,
        setHideHardwareMenu,
        hideDashboardMenu,
        setHideDashboardMenu,
        hideGamesMenu,
        setHideGamesMenu,
        hideToysToLifeMenu,
        setHideToysToLifeMenu,
        hideEventsMenu,
        setHideEventsMenu,
        hideAchievementsMenu,
        setHideAchievementsMenu,
        hideInsightsMenu,
        setHideInsightsMenu,
        hideDisplayModeMenu,
        setHideDisplayModeMenu,
        hidePublicCollectionMenu,
        setHidePublicCollectionMenu,
        hideGameDetailsAbout,
        setHideGameDetailsAbout,
        hideGameDetailsTags,
        setHideGameDetailsTags,
        hideGameDetailsLibrary,
        setHideGameDetailsLibrary,
        hideGameDetailsPlayers,
        setHideGameDetailsPlayers,
        hideGameDetailsAddons,
        setHideGameDetailsAddons,
        hideGameDetailsProgress,
        setHideGameDetailsProgress,
        hideGameDetailsGuides,
        setHideGameDetailsGuides,
        hideGameDetailsNotes,
        setHideGameDetailsNotes,
        startPage,
        setStartPage,
        menuOrder,
        setMenuOrder,
        resetAppearance,
      }}
    >
      {children}
    </AppearanceContext.Provider>
  );
};
