import { apiClient } from "./client";

export interface AppearanceSettings {
  accentColor: string;
  appTitle: string;
  appIcon: string;
  cardSize: number;
  hideHardwareMenu: boolean;
  hideDashboardMenu: boolean;
  hideGamesMenu: boolean;
  hideToysToLifeMenu: boolean;
  hideEventsMenu: boolean;
  hideAchievementsMenu: boolean;
  hideInsightsMenu: boolean;
  hideDisplayModeMenu: boolean;
  hidePublicCollectionMenu: boolean;
  hideGameDetailsAbout: boolean;
  hideGameDetailsTags: boolean;
  hideGameDetailsLibrary: boolean;
  hideGameDetailsPlayers: boolean;
  hideGameDetailsAddons: boolean;
  hideGameDetailsProgress: boolean;
  hideGameDetailsGuides: boolean;
  hideGameDetailsNotes: boolean;
  startPage: string;
  menuOrder: string[];
}

export async function getAppearance(): Promise<AppearanceSettings> {
  const response = await apiClient.get<AppearanceSettings>("/api/settings/appearance");
  return response.data;
}

export async function updateAppearance(
  settings: Partial<AppearanceSettings>
): Promise<AppearanceSettings> {
  const response = await apiClient.put<AppearanceSettings>("/api/settings/appearance", settings);
  return response.data;
}
