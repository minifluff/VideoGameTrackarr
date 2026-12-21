export type GameCategory =
  | "main_game"
  | "dlc_addon"
  | "expansion"
  | "bundle"
  | "standalone_expansion"
  | "mod"
  | "episode"
  | "season"
  | "remake"
  | "remaster"
  | "expanded_game"
  | "port"
  | "fork"
  | "pack"
  | "update";

export interface PlatformResponse {
  id: number;
  igdbId: number | null;
  name: string;
  slug: string | null;
  abbreviation: string | null;
  // Bookshelf mode: blank spine template image for this platform's cases.
  spineTemplateUrl: string | null;
  // Bookshelf mode: user-chosen actual case size (mm) for this platform.
  caseHeightMm: number | null;
  caseSpineMm: number | null;
  // Bookshelf mode: generic-spine colour override and icon key.
  spineColor: string | null;
  spineIcon: string | null;
  spineIconUrl: string | null;
  gameCount: number;
}

// A Games → Platforms card: a platform with copies in your library.
export interface LibraryPlatform {
  id: number;
  name: string;
  slug: string | null;
  abbreviation: string | null;
  // Only set on a PC storefront/format card (see utils/platformScope.ts).
  format: MediaFormat | null;
  storefront: string | null;
  ownedCount: number;
  wishlistedCount: number;
  // How many distinct games with a copy on this card (owned or wishlisted) are
  // hidden — when it covers ownedCount + wishlistedCount the whole card is
  // hidden unless Show Hidden is checked.
  hiddenGameCount: number;
}

export interface RegionResponse {
  id: number;
  name: string;
}

// Released vs not out yet; a game with no release date (announced/TBA) counts as upcoming.
export type ReleaseStatus = "released" | "upcoming";

// A genre at least one owned or wishlisted game has — the Genre filter's options.
// GET /api/genres only lists library genres, with how many games have each.
export interface GenreResponse {
  id: number;
  name: string;
  slug: string | null;
  gameCount: number;
}

export type PlayStatus =
  | "none"
  | "not_started"
  | "backlog"
  | "playing"
  | "on_hold"
  | "endless"
  | "completed"
  | "abandoned";

// The MUI Chip colour each play status is shown in.
export type PlayStatusColor = "default" | "info" | "success" | "error" | "warning" | "secondary";

// One slim Bookshelf row per owned (game x platform) from
// GET /api/games/bookshelf — the shelf page loads only this, not the full
// games list plus every library item.
export interface BookshelfEntry {
  gameId: number;
  gameSlug: string | null;
  gameUuid: string;
  name: string;
  platformLabel: string;
  formats: string[];
  hideFromPublic: boolean;
}

// Public (share-link) Bookshelf payload: the same slim entries as the
// private endpoint, plus the platform display records the cases render with.
export interface PublicBookshelfPlatform {
  label: string;
  name: string;
  abbreviation: string | null;
  spineTemplateUrl: string | null;
  caseHeightMm: number | null;
  caseSpineMm: number | null;
  spineColor: string | null;
  spineIcon: string | null;
  spineIconUrl: string | null;
}

export interface PublicBookshelf {
  entries: BookshelfEntry[];
  platforms: PublicBookshelfPlatform[];
}

export interface GameSummary {
  id: number;
  uuid: string;
  igdbId: number | null;
  name: string;
  slug: string | null;
  coverUrl: string | null;
  // Spine art for Bookshelf mode — an uploaded /uploads/spines/... URL or an
  // external one; null renders a generated platform-coloured spine instead.
  spineUrl: string | null;
  category: GameCategory | null;
  firstReleaseDate: number | null;
  owned: boolean;
  wishlisted: boolean;
  playStatus: PlayStatus | null;
  rating: number | null;
  isOnSale: boolean;
  // True only for a game (or addon) that only exists locally because a Collection/Series
  // "what's missing" resync discovered it, and hasn't been claimed since. Distinguishes a
  // discovered-but-unclaimed game (greyscale + "Missing" chip) from a manually-added one
  // that just isn't owned/wishlisted yet (greyscale, no chip) — see GameCard.tsx.
  autoDiscovered: boolean;
  hideFromPublic: boolean;
  ownedPlatforms: string[];
  // Only on a GET /api/games search: the alternative name that matched when the game's own
  // name didn't (e.g. "GTA 6" for Grand Theft Auto VI). Shown by the header search.
  matchedAlias?: string | null;
  // The Date Added sort's effective date, as unix seconds (see the backend's
  // _effective_date_added_epoch) — only populated by GET /api/games. The
  // Timeline view groups by its year when the list is sorted by Date Added.
  dateAdded?: number | null;
}

export interface GameProgress {
  // Null for the derived-summary embed when a game has no progress on any platform yet;
  // always set for a row returned from the per-platform list/create/update endpoints.
  id: number | null;
  gameId: number;
  platformId: number | null;
  platformName: string | null;
  playStatus: PlayStatus;
  playtimeMinutes: number;
  rating: number | null;
  review: string | null;
  startedAt: string | null;
  completedAt: string | null;
  lastPlayedAt: string | null;
}

export interface GameProgressCreateInput {
  platformId: number;
  playStatus?: PlayStatus;
  playtimeMinutes?: number;
  rating?: number | null;
  review?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  lastPlayedAt?: string | null;
}

export interface GameProgressUpdateInput {
  playStatus?: PlayStatus;
  playtimeMinutes?: number;
  rating?: number | null;
  review?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  lastPlayedAt?: string | null;
}

export interface PlaySession {
  id: number;
  gameId: number;
  platformId: number;
  platformName: string | null;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  // Whether its minutes are part of the platform's playtime in Progress.
  addToPlaytime: boolean;
  notes: string | null;
}

export interface PlaySessionInput {
  platformId: number;
  startedAt: string;
  endedAt?: string | null;
  durationMinutes?: number | null;
  addToPlaytime?: boolean;
  notes?: string | null;
}

export interface Note {
  id: number;
  gameId: number;
  body: string;
  createdAt: string;
  updatedAt: string;
}

// Guides & Cheats (backend/app/schemas/guide.py): an uploaded file or a saved link.
export type GuideKind = "guide" | "cheat";
export type GuideSource = "file" | "link";
export type GuideFormat = "pdf" | "docx" | "md" | "txt";

export interface Guide {
  id: number;
  gameId: number;
  name: string;
  kind: GuideKind;
  source: GuideSource;
  platformId: number | null;
  platformName: string | null;
  url: string | null;
  // The link's host without "www.", for the row's subtitle.
  domain: string | null;
  originalFilename: string | null;
  mediaFormat: GuideFormat | null;
  sizeBytes: number | null;
  // A file entry whose file isn't on the server (restored from a backup without files).
  fileMissing: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GuideChanges {
  name?: string | null;
  kind?: GuideKind;
  platformId?: number | null;
  url?: string;
}

export interface GuideUploadOptions {
  maxUploadMb: number;
  extensions: string[];
}

export interface DeviceNote {
  id: number;
  deviceId: number;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccessoryNote {
  id: number;
  accessoryId: number;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: number;
  name: string;
  color: string | null;
  textColor: string | null;
  gameCount?: number;
}

// Powers the Games page's bulk "Manage Tags" dialog — every tag in the library, paired with
// which of a given set of games currently have it (not just a count, so multiple tags'
// coverage can be unioned client-side for an exact "remove from N games" preview).
export interface TagCoverage {
  id: number;
  name: string;
  color: string | null;
  textColor: string | null;
  gameIds: number[];
}

export interface PublicGameSummary {
  id: number;
  name: string;
  coverUrl: string | null;
  category: GameCategory | null;
  firstReleaseDate: number | null;
  owned: boolean;
  wishlisted: boolean;
  ownedPlatforms: string[];
  ownedFormats: string[];
  ownedEditions: string[];
  ownedCopies?: PublicOwnedCopy[];
}

export interface PublicOwnedCopy {
  platform: string | null;
  edition: string | null;
  format: string | null;
}

// GET /api/public/{token}/games/{id}: just the About section's data (no tags, progress
// or notes). rating and the hierarchical parent fields are always null. Includes the
// owned copies list (platform/edition/format) at the owner's request.
export type PublicGameDetail = PublicGameSummary &
  GameAboutData & { ownedCopies: PublicOwnedCopy[] };

export interface PublicDeviceSummary {
  id: number;
  officialName: string;
  manufacturerName: string;
  hardwarePlatformName: string | null;
  imageUrl: string | null;
  isCustom: boolean;
  owned: boolean;
  wishlisted: boolean;
  ownedQuantity: number;
}

export interface PublicAccessorySummary {
  id: number;
  officialName: string;
  manufacturerName: string;
  imageUrl: string | null;
  isCustom: boolean;
  owned: boolean;
  wishlisted: boolean;
  ownedQuantity: number;
}

export interface CatalogRef {
  id: number;
  name: string;
  slug: string | null;
}

export interface CatalogRefSummary extends CatalogRef {
  gameCount: number;
  // How many of the counted (owned) games are hidden — when it equals
  // gameCount the whole collection/series is hidden unless Show Hidden is checked.
  hiddenGameCount: number;
  // Up to 4: games you have first, then the earliest released.
  coverUrls: string[];
}

export type CompanyRole = "developer" | "publisher" | "porting" | "supporting";

export interface GameCompany {
  id: number;
  name: string;
  slug: string | null;
  logoUrl: string | null;
  role: CompanyRole;
}

export interface GameVideo {
  id: number;
  name: string | null;
  videoId: string;
}

export type IgdbReleaseRegion =
  | "europe"
  | "north_america"
  | "australia"
  | "new_zealand"
  | "japan"
  | "china"
  | "asia"
  | "worldwide";

export interface GameReleaseDate {
  id: number;
  date: number | null;
  human: string | null;
  platformName: string | null;
  releaseRegion: IgdbReleaseRegion | null;
}

export interface GameDetail extends GameSummary {
  // Store URLs are detail-only (the backend summary no longer ships them).
  steamStoreUrl: string | null;
  xboxStoreUrl: string | null;
  playstationStoreUrl: string | null;
  nintendoStoreUrl: string | null;
  epicGamesStoreUrl: string | null;
  gogStoreUrl: string | null;
  summary: string | null;
  storyline: string | null;
  edition: string | null;
  igdbUrl: string | null;
  steamAppId: number | null;
  // When the game was added to the library — the Date Added on the game page.
  createdAt: string;
  parentGameId: number | null;
  parentGameName: string | null;
  parentGameSlug: string | null;
  parentGameUuid: string | null;
  displayParentGameId: number | null;
  displayParentGameName: string | null;
  displayParentGameSlug: string | null;
  displayParentGameUuid: string | null;
  externalParentName: string | null;
  externalParentIgdbUrl: string | null;
  // How it's played, from IGDB (null = IGDB doesn't say), and the local player count set by
  // hand over IGDB's — the Players section.
  localPlayers: number | null;
  localPlayersOverride: number | null;
  // IGDB had no count: another source's (see the players_fill job).
  localPlayersFallback: number | null;
  localPlayersFallbackSource: "pcgamingwiki" | "steam" | null;
  onlineMultiplayer: boolean | null;
  coop: boolean | null;
  // Main story, in seconds.
  timeToBeatMain: number | null;
  progress: GameProgress;
  tags: Tag[];
  genres: CatalogRef[];
  companies: GameCompany[];
  franchises: CatalogRef[];
  collections: CatalogRef[];
  platforms: PlatformResponse[];
  screenshotUrls: string[];
  artworkUrls: string[];
  videos: GameVideo[];
  releaseDates: GameReleaseDate[];
  igdbStatus: number | null;
  // IGDB members' average rating, 0-100, and how many members it is based on —
  // what the game page's "IGDB Rating" chip reads. Distinct from `rating`
  // (GameSummary), which is the user's own 0-10 rating.
  igdbRating: number | null;
  igdbRatingCount: number | null;
  gameModes: string[];
  ageRatings: Record<string, string>;
  timeToBeat: { hastily: number | null; normally: number | null; completely: number | null; count: number | null } | null;
  alternativeNames: GameAlternativeName[];
}

// One of IGDB's other names for a game (the About section's "Also known as").
export interface GameAlternativeName {
  name: string;
  // IGDB's label, e.g. "Acronym" or "Japanese title".
  comment: string | null;
}

// Exactly what GameAboutSection reads — satisfied by a real GameDetail and by the Add Game
// page's IGDB preview (IgdbGamePreview), which is never stored locally.
export type GameAboutData = Pick<
  GameDetail,
  | "name"
  | "category"
  | "igdbId"
  | "igdbUrl"
  | "firstReleaseDate"
  | "summary"
  | "storyline"
  | "edition"
  | "rating"
  | "parentGameId"
  | "parentGameName"
  | "parentGameSlug"
  | "parentGameUuid"
  | "displayParentGameId"
  | "displayParentGameName"
  | "displayParentGameSlug"
  | "displayParentGameUuid"
  | "externalParentName"
  | "externalParentIgdbUrl"
  | "genres"
  | "companies"
  | "franchises"
  | "collections"
  | "platforms"
  | "screenshotUrls"
  | "artworkUrls"
  | "videos"
  | "releaseDates"
  | "steamStoreUrl"
  | "xboxStoreUrl"
  | "playstationStoreUrl"
  | "nintendoStoreUrl"
  | "epicGamesStoreUrl"
  | "gogStoreUrl"
  | "igdbStatus"
  | "igdbRating"
  | "igdbRatingCount"
  | "gameModes"
  | "ageRatings"
  | "timeToBeat"
> & {
  // On a library game and the Add Game preview; absent on the public share page.
  alternativeNames?: GameAlternativeName[];
};

// GET /api/igdb/games/{igdbId}: a game straight from IGDB for the Add Game preview page —
// never stored locally. Same field shapes as GameDetail for everything GameAboutSection reads.
export type IgdbGamePreview = GameAboutData &
  Pick<GameDetail, "slug" | "coverUrl" | "owned" | "wishlisted" | "isOnSale" | "autoDiscovered"> & {
    igdbId: number;
    // Set when this IGDB game is already in the library — the page redirects to it.
    localGame: { slug: string | null; uuid: string; name: string } | null;
  };

export interface NamedCount {
  name: string;
  count: number;
}

export interface DashboardStats {
  totalOwned: number;
  totalWishlisted: number;
  totalTracked: number;
  totalPlaytimeMinutes: number;
  averageRating: number | null;
  playStatusBreakdown: Partial<Record<PlayStatus, number>>;
  platformBreakdown: NamedCount[];
  genreBreakdown: NamedCount[];
  formatBreakdown: NamedCount[];
  recentlyAdded: GameSummary[];
  recentlyPlayed: GameSummary[];
  // The Now Playing strip — same games, same order, as the games list's
  // playStatuses=playing filter, without fetching the whole library.
  nowPlaying: GameSummary[];
  wishlistedGames: WishlistedGameSummary[];
  // The Physical-filtered twin of wishlistedGames (newest physical wishlist
  // copies first, same cap) — the carousel's Physical checkbox reads this
  // list directly instead of filtering the capped overall list.
  wishlistedPhysicalGames: WishlistedGameSummary[];
}

// A wishlisted game on the dashboard, with the formats of its wishlist
// copies — the Wishlisted Games row's Physical filter reads these. The
// shared GameSummary stays lean; this shape is only for that row.
export interface WishlistedGameSummary extends GameSummary {
  formats: MediaFormat[];
}

export type DashboardItemKind = "game" | "device" | "accessory";

export interface UpcomingRelease {
  kind: DashboardItemKind;
  game?: GameSummary;
  device?: DeviceSummary;
  accessory?: AccessorySummary;
  releaseDate: string;
}

export interface CatalogBrowseResult {
  id: number;
  name: string;
  slug: string | null;
  games: GameSummary[];
  addons: GameSummary[];
}

export interface ManualGameInput {
  name: string;
  category?: GameCategory;
  firstReleaseDate?: number | null;
  summary?: string | null;
  storyline?: string | null;
  edition?: string | null;
  coverUrl?: string | null;
  parentGameId?: number | null;
  developedBy?: string[];
  publishedBy?: string[];
  platformNames?: string[];
  notes?: string | null;
  steamAppId?: number;
  // Uploaded with uploadGameMedia, in display order.
  screenshotUrls?: string[];
  artworkUrls?: string[];
  videos?: ManualGameVideoInput[];
}

// A YouTube video, stored like IGDB's: its title and YouTube's video id.
export interface ManualGameVideoInput {
  name: string | null;
  videoId: string;
}

export interface BackupRestoreResult {
  restoredGames: number;
  restoredLibraryItems: number;
  restoredGuideFiles: number;
  safetySnapshotPath: string;
}

export type RestoreJobStatus = "idle" | "running" | "completed" | "failed";

export interface RestoreStatus {
  status: RestoreJobStatus;
  startedAt: string | null;
  finishedAt: string | null;
  result: BackupRestoreResult | null;
  error: string | null;
}

export type CatalogResyncJobStatus = "idle" | "running" | "completed" | "failed";
export type CatalogResyncKind = "collection" | "franchise";

export interface CatalogResyncProgress {
  current: number;
  total: number;
}

export interface CatalogResyncFailure {
  igdbId: number;
  error: string;
}

export interface CatalogResyncResult {
  totalCandidates: number;
  added: number;
  skippedExisting: number;
  failed: number;
  failures: CatalogResyncFailure[];
}

export interface CatalogResyncStatus {
  status: CatalogResyncJobStatus;
  kind: CatalogResyncKind | null;
  refSlug: string | null;
  refName: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  progress: CatalogResyncProgress | null;
  result: CatalogResyncResult | null;
  error: string | null;
}

export type JobRunStatus = "idle" | "running" | "completed" | "failed";

export interface ResyncJobFailure {
  gameId: number;
  gameName: string;
  // Link identity for the game page (see utils/identifiers.gameIdentifier); null when
  // the failure predates the link or the game row is gone, and then the name renders
  // as plain text. Older runs stored snake_case keys and no identity at all.
  gameSlug: string | null;
  gameUuid: string | null;
  error: string;
}

// Shared by all four resync_* jobs (resync_all/resync_games/resync_collections/
// resync_series) — they differ in which catalog fields get written per game, not in the
// shape of their run result.
export interface ResyncJobResult {
  total: number;
  succeeded: number;
  failed: number;
  failures: ResyncJobFailure[];
}

export interface JobProgress {
  current: number;
  total: number;
}

export interface JobRun {
  status: JobRunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  // Generic at the framework level — every job registered today happens to return
  // ResyncJobResult, but a future job's result shape is unconstrained.
  result: Record<string, unknown> | null;
  error: string | null;
  // Only set while status is "running" — cleared back to null once a job finishes, since
  // the final counts already live in `result`.
  progress: JobProgress | null;
}

export interface JobSchedule {
  enabled: boolean;
  cronExpression: string | null;
  nextRunAt: string | null;
  timezone: string | null;
}

export type JobRunTrigger = "manual" | "scheduled" | "catch_up";
// "running" only while the run is in progress; never "idle" (that's in-memory run state).
export type JobRunLogStatus = "running" | "completed" | "failed";

export interface JobRunLogSummary {
  id: number;
  trigger: JobRunTrigger;
  status: JobRunLogStatus;
  startedAt: string;
  finishedAt: string | null;
  // Numeric counts only (the failures list is left out of the run list).
  result: Record<string, unknown> | null;
  error: string | null;
}

export interface JobRunLogLine {
  t: string;
  level: "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";
  msg: string;
}

export interface JobRunLog extends JobRunLogSummary {
  lines: JobRunLogLine[];
}

export interface JobSummary {
  id: string;
  run: JobRun;
  schedule: JobSchedule;
}

export interface VersionInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseUrl: string | null;
}

export type LibraryStatus = "owned" | "wishlist";
export type MediaFormat = "physical" | "digital" | "iso" | "rom" | "abandonware" | "subscription" | "other";
export type GameSortOption =
  | "name_asc"
  | "name_desc"
  | "release_date_asc"
  | "release_date_desc"
  | "date_added_desc"
  | "date_added_asc"
  | "type_asc"
  | "type_desc"
  | "platforms_asc"
  | "platforms_desc"
  | "play_status_asc"
  | "play_status_desc"
  | "rating_asc"
  | "rating_desc"
  | "library_asc"
  | "library_desc"
  | "labels_asc"
  | "labels_desc";
export type CatalogSortOption = "name_asc" | "name_desc" | "count_desc";
export type RatingBoard = "esrb" | "pegi" | "cero" | "usk" | "grac" | "classind" | "acb" | "iarc";

// Which case a physical copy came in (backend CaseType).
export type CaseType = "standard" | "steelbook" | "standard_and_steelbook";

// One condition scale, best first, shared by game copies and owned consoles and
// accessories (backend CopyCondition). Null on a copy means not set.
export type CopyCondition =
  | "sealed"
  | "mint"
  | "like_new"
  | "very_good"
  | "good"
  | "fair"
  | "poor"
  | "damaged";

// Where an owned copy is (backend Whereabouts). A loaned copy still counts as owned;
// sold, traded and lost ones no longer do.
export type Whereabouts = "in_collection" | "loaned" | "sold" | "traded" | "lost";

// The whereabouts fields every owned copy (game, console, accessory) carries.
export interface WhereaboutsFields {
  whereabouts: Whereabouts;
  whereaboutsTo: string | null;
  // yyyy-mm-dd, or null.
  whereaboutsDate: string | null;
  soldPrice: number | null;
}

export interface LibraryItem extends WhereaboutsFields {
  id: number;
  gameId: number;
  platformId: number | null;
  platformName: string | null;
  platformSlug: string | null;
  regionId: number | null;
  regionName: string | null;
  status: LibraryStatus;
  format: MediaFormat | null;
  digitalStorefront: string | null;
  ratingBoard: RatingBoard | null;
  edition: string | null;
  price: number | null;
  targetPrice: number | null;
  trackForSales: boolean;
  acquiredAt: string | null;
  notes: string | null;
  caseType: CaseType;
  condition: CopyCondition | null;
  purchasedFrom: string | null;
  productCode: string | null;
  location: string | null;
  isOnSale: boolean;
  salePriceAmount: number | null;
  salePriceCurrency: string | null;
  saleShopName: string | null;
  saleCut: number | null;
  // Every ROM attached to this copy (e.g. several regions or revisions), oldest first.
  roms: RomFileSummary[];
}

export interface LibraryListItem {
  id: number;
  gameId: number;
  gameName: string;
  gameUuid: string;
  status: LibraryStatus;
  platformName: string | null;
  edition: string | null;
  format: string | null;
  firstReleaseDate: number | null;
  dateAdded: string | null;
  tagNames: string[];
  notes: string | null;
  acquiredAt: string | null;
  digitalStorefront: string | null;
  hideFromPublic: boolean;
}

export type RomUnplayableReason = "unsupported_platform" | "unsupported_file_type" | "missing_bios";

// A ROM attached to one owned ROM/Abandonware/ISO copy. playable/core are resolved by the
// backend (backend/app/services/emulation_cores.py) — never re-derived here.
export interface RomFileSummary {
  id: number;
  label: string | null;
  originalFilename: string;
  sizeBytes: number;
  extension: string;
  isArchive: boolean;
  playable: boolean;
  core: string | null;
  unplayableReason: RomUnplayableReason | null;
  // With unplayableReason "missing_bios": the BIOS system (Settings → Emulation) it needs.
  missingBiosSystem: string | null;
  // Plays in its own cross-origin-isolated tab (DOS, PSP) rather than the in-page dialog.
  isolated: boolean;
  saveStateCount: number;
  hasInGameSave: boolean;
}

// One EmulatorJS save state stored on the server (backend RomSaveState).
export interface SaveState {
  id: number;
  createdAt: string;
  sizeBytes: number;
  hasScreenshot: boolean;
}

// A started in-browser play session (POST /api/roms/{id}/play-session) — not to be confused
// with PlaySession above, which is a logged play-time record.
export interface EmulatorSession {
  romUrl: string;
  core: string;
  gameName: string;
  isolated: boolean;
  // Uploaded BIOS files the player writes into the emulator's filesystem before starting.
  biosFiles: { filename: string; url: string }[];
  // Extra EmulatorJS core options (EJS_defaultOptions) this session needs.
  coreOptions: Record<string, string>;
}

// Settings → Emulation: one BIOS system (GET /api/emulation/bios).
export interface BiosAcceptedFile {
  filename: string;
  note: string | null;
  satisfies: boolean;
  hasReferenceHash: boolean;
}

export interface BiosUploadedFile {
  id: number;
  filename: string;
  sizeBytes: number;
  md5: string;
  recognized: boolean;
  updatedAt: string;
}

export interface BiosSystem {
  key: string;
  label: string;
  required: boolean;
  ready: boolean;
  systems: string[];
  acceptedFiles: BiosAcceptedFile[];
  uploadedFiles: BiosUploadedFile[];
}

export interface EmulatorCoreInfo {
  core: string;
  system: string;
  license: string;
  upstreamUrl: string;
  nonCommercial: boolean;
}

// GET /api/emulation — the backend's own upload allowlists/size cap, so the upload picker
// never keeps a second copy of them.
export interface EmulationConfig {
  emulatorjsVersion: string;
  cores: EmulatorCoreInfo[];
  allowedUploadExtensions: Partial<Record<MediaFormat, string[]>>;
  maxUploadMb: number;
  // Platforms some bundled core plays — ROMs can only be uploaded for these.
  supportedPlatformSlugs: string[];
}

export interface LibraryItemInput {
  status: LibraryStatus;
  platformId?: number | null;
  regionId?: number | null;
  format?: MediaFormat | null;
  digitalStorefront?: string | null;
  ratingBoard?: RatingBoard | null;
  edition?: string | null;
  price?: number | null;
  targetPrice?: number | null;
  trackForSales?: boolean;
  acquiredAt?: string | null;
  notes?: string | null;
  caseType?: CaseType;
  condition?: CopyCondition | null;
  purchasedFrom?: string | null;
  productCode?: string | null;
  location?: string | null;
  whereabouts?: Whereabouts;
  whereaboutsTo?: string | null;
  whereaboutsDate?: string | null;
  soldPrice?: number | null;
}

// Step 3 of BulkAddDialog — a deliberate subset of LibraryItemInput (just Ownership/
// Platform/Format/Digital Storefront), applied identically to every successfully-imported
// game. Matches the backend's BulkImportLibraryDefaults exactly.
export interface BulkImportLibraryDefaults {
  status: LibraryStatus;
  platformId?: number | null;
  format?: MediaFormat | null;
  digitalStorefront?: string | null;
}

export interface BulkImportRequest {
  igdbIds: number[];
  tagIds?: number[];
  libraryDefaults?: BulkImportLibraryDefaults | null;
}

export type BulkImportJobStatus = "idle" | "running" | "completed" | "failed";

export interface BulkImportFailure {
  igdbId: number;
  gameName: string | null;
  error: string;
}

export interface BulkImportResult {
  total: number;
  succeeded: number;
  failed: number;
  failures: BulkImportFailure[];
}

export interface BulkImportStatusResponse {
  status: BulkImportJobStatus;
  startedAt: string | null;
  finishedAt: string | null;
  progress: { current: number; total: number } | null;
  result: BulkImportResult | null;
  error: string | null;
}

export interface IgdbParentGame {
  igdbId: number;
  name: string;
}

export interface IgdbSearchResult {
  igdbId: number;
  name: string;
  slug: string | null;
  summary: string | null;
  coverUrl: string | null;
  category: GameCategory | null;
  firstReleaseDate: number | null;
  parentGame: IgdbParentGame | null;
}

export interface DuplicateLibraryItemGroup {
  gameId: number;
  gameName: string;
  gameSlug: string | null;
  gameUuid: string;
  items: LibraryItem[];
}

export interface IgnoredDuplicateGroup {
  id: number;
  gameId: number;
  gameName: string;
  gameSlug: string | null;
  gameUuid: string;
  status: LibraryStatus;
  platformId: number | null;
  platformName: string | null;
  regionId: number | null;
  regionName: string | null;
  format: MediaFormat | null;
  edition: string | null;
}

export interface IgnoreDuplicateGroupRequest {
  gameId: number;
  status: LibraryStatus;
  platformId: number | null;
  regionId: number | null;
  format: MediaFormat | null;
  edition: string | null;
}

export interface InsightGameRef {
  id: number;
  uuid: string;
  name: string;
  slug: string | null;
  coverUrl: string | null;
  category: GameCategory | null;
  firstReleaseDate: number | null;
  // GameCard needs these to decide greyscale/the "Missing" chip — see GameCard.tsx.
  owned: boolean;
  wishlisted: boolean;
  autoDiscovered: boolean;
}

export interface MissingAddonsEntry {
  game: InsightGameRef;
  missingAddons: InsightGameRef[];
}

export interface OnSaleItem {
  libraryItemId: number;
  game: InsightGameRef;
  currentPriceAmount: number;
  currentPriceCurrency: string | null;
  currentShopName: string | null;
  currentCut: number | null;
  historicalLowAmount: number | null;
  historicalLowCurrency: string | null;
  historicalLowShopName: string | null;
  historicalLowAt: string | null;
  targetPrice: number | null;
  isTargetHit: boolean;
}

// The four Insights attention tiles' counts — the same numbers the full
// list endpoints' lengths give, without fetching the lists.
export interface AttentionCounts {
  missingAddons: number;
  duplicates: number;
  orphans: number;
  onSale: number;
}

export interface InsightAccessoryRef {
  id: number;
  uuid: string;
  officialName: string;
  imageUrl: string | null;
  manufacturerName: string;
  // No hardware reference catalog entry (the "Custom" chip).
  isCustom: boolean;
  // Always owned (the page's premise); also wishlisted, and how many copies are owned.
  wishlisted: boolean;
  ownedQuantity: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
}

export interface OverviewSectionSetting {
  key: string;
  hidden: boolean;
}

export interface FilterFieldSetting {
  key: string;
  hidden: boolean;
}

export interface CurrentUser {
  id: number;
  username: string;
  // The Dashboard's sections in order; null until customised (see hooks/useOverviewLayout.ts).
  overviewLayout: OverviewSectionSetting[] | null;
  // The Dashboard's card-size scale (0.5 small, 1.0 medium, 2.0 large); null means medium.
  overviewCardSize: number | null;
  // The Games filter dialog's fields in order; null until customised (see hooks/useFilterLayout.ts).
  filterLayout: FilterFieldSetting[] | null;
}

export interface SetupStatus {
  setupRequired: boolean;
}

export interface NamedLookup {
  id: number;
  name: string;
}

// A Hardware → Platforms card: a hardware platform with owned or wishlisted devices or
// accessories (an accessory counts on every platform it's compatible with).
export interface LibraryHardwarePlatform extends NamedLookup {
  deviceCount: number;
  accessoryCount: number;
  ownedCount: number;
  wishlistedCount: number;
}

// Hardware shares the game copies' condition scale (backend CopyCondition); the name is
// kept for the hardware components that already use it.
export type HardwareCondition = CopyCondition;

export type HardwareReferenceType = "Device" | "Accessory";

// One row imported from docs/data/hardware/*.csv — powers the Brand/Console/Variant cascades on
// the Add Device/Add Accessory (Predefined) forms. See DevicePredefinedFields.tsx /
// AccessoryPredefinedFields.tsx.
export interface HardwareReferenceEntry {
  id: number;
  brand: string;
  family: string | null;
  generation: string;
  generationShort: string | null;
  artefact: string;
  officialName: string;
  category: string;
  type: HardwareReferenceType;
  releaseDate: string | null;
  discontinued: boolean;
  compatibility: string | null;
  summary: string | null;
  imageUrl: string | null;
}

// Nested "rich data" block on Device/Accessory detail responses — only the fields not
// already represented on the catalog row itself.
export interface HardwareReferenceSummary {
  family: string | null;
  artefact: string;
  category: string;
  releaseDate: string | null;
  discontinued: boolean;
  compatibility: string | null;
  summary: string | null;
  imageUrl: string | null;
}

export interface DeviceSummary {
  id: number;
  uuid: string;
  manufacturerId: number;
  manufacturerName: string;
  hardwarePlatformId: number | null;
  hardwarePlatformName: string | null;
  deviceTypeId: number;
  officialName: string;
  model: string | null;
  revision: string | null;
  storageVariantName: string | null;
  colorId: number | null;
  colorName: string | null;
  ratingBoard: RatingBoard | null;
  imageUrl: string | null;
  // Not linked to a hardware reference catalog entry; shown with a "Custom" chip, like a
  // game with no igdbId.
  isCustom: boolean;
  owned: boolean;
  wishlisted: boolean;
  ownedQuantity: number;
  wishlistedQuantity: number;
}

export interface LinkedAccessory {
  id: number;
  uuid: string;
  officialName: string;
}

export interface DeviceDetail extends DeviceSummary {
  linkedAccessories: LinkedAccessory[];
  hardwareReference: HardwareReferenceSummary | null;
  tags: Tag[];
}

export interface DeviceInput {
  manufacturer: string;
  deviceType: string;
  hardwarePlatform?: string | null;
  officialName: string;
  model?: string | null;
  revision?: string | null;
  storageVariant?: string | null;
  color?: string | null;
  ratingBoard?: RatingBoard | null;
  // Set by DevicePredefinedFields.tsx once it resolves a matching HardwareReferenceEntry —
  // links the catalog row to its source reference row. Omitted for any future custom-device
  // creation, which has no reference row to match.
  hardwareReferenceEntryId?: number | null;
  // Bundled in the same create call as the catalog fields above — see
  // device_service.create_device and AddDeviceForm.tsx.
  ownership?: UserDeviceInput;
}

export interface CompatiblePlatform {
  id: number;
  name: string;
}

export interface AccessorySummary {
  id: number;
  uuid: string;
  manufacturerId: number;
  manufacturerName: string;
  accessoryTypeId: number;
  accessoryTypeName: string;
  officialName: string;
  model: string | null;
  revision: string | null;
  edition: string | null;
  // Year only — Custom Accessory only ever collects a release year.
  releaseDate: number | null;
  colorId: number | null;
  colorName: string | null;
  ratingBoard: RatingBoard | null;
  imageUrl: string | null;
  summary: string | null;
  // Made with Add Accessory's Custom mode (no hardware reference catalog entry); shown with a
  // "Custom" chip, like a game with no igdbId.
  isCustom: boolean;
  owned: boolean;
  wishlisted: boolean;
  ownedQuantity: number;
  wishlistedQuantity: number;
}

export interface LinkedDevice {
  id: number;
  uuid: string;
  officialName: string;
}

export interface AccessoryDetail extends AccessorySummary {
  compatiblePlatforms: CompatiblePlatform[];
  linkedDevices: LinkedDevice[];
  linkedAccessories: LinkedAccessory[];
  hardwareReference: HardwareReferenceSummary | null;
  tags: Tag[];
}

export interface AccessoryInput {
  manufacturer: string;
  accessoryType: string;
  officialName: string;
  model?: string | null;
  revision?: string | null;
  edition?: string | null;
  releaseDate?: number | null;
  color?: string | null;
  ratingBoard?: RatingBoard | null;
  summary?: string | null;
  deviceIds?: number[];
  accessoryIds?: number[];
  imageUrl?: string | null;
  compatiblePlatforms?: string[];
  // Set by AccessoryPredefinedFields.tsx once it resolves a matching HardwareReferenceEntry.
  // Omitted for custom-mode accessories, which have no reference row to match.
  hardwareReferenceEntryId?: number | null;
  // Bundled in the same create call as the catalog fields above — see
  // accessory_service.create_accessory and AddAccessoryForm.tsx.
  ownership?: UserAccessoryInput;
}

export interface UserDevice extends WhereaboutsFields {
  id: number;
  deviceId: number;
  status: LibraryStatus;
  condition: HardwareCondition | null;
  purchasePrice: number | null;
  serialNumber: string | null;
  notes: string | null;
}

export interface UserDeviceInput {
  status: LibraryStatus;
  condition?: HardwareCondition | null;
  purchasePrice?: number | null;
  serialNumber?: string | null;
  notes?: string | null;
  whereabouts?: Whereabouts;
  whereaboutsTo?: string | null;
  whereaboutsDate?: string | null;
  soldPrice?: number | null;
}

export interface UserAccessory extends WhereaboutsFields {
  id: number;
  accessoryId: number;
  status: LibraryStatus;
  condition: HardwareCondition | null;
  purchasePrice: number | null;
  serialNumber: string | null;
  notes: string | null;
}

export interface UserAccessoryInput {
  status: LibraryStatus;
  condition?: HardwareCondition | null;
  purchasePrice?: number | null;
  serialNumber?: string | null;
  notes?: string | null;
  whereabouts?: Whereabouts;
  whereaboutsTo?: string | null;
  whereaboutsDate?: string | null;
  soldPrice?: number | null;
}

export interface RecentlyAddedHardwareItem {
  kind: "device" | "accessory";
  device?: DeviceSummary;
  accessory?: AccessorySummary;
}

export interface HardwareStats {
  ownedConsoles: number;
  ownedAccessories: number;
  wishlistHardware: number;
  manufacturerDistribution: NamedCount[];
  platformDistribution: NamedCount[];
  collectionValue: number;
  recentlyAdded: RecentlyAddedHardwareItem[];
}

export interface EventSummary {
  id: number;
  name: string;
  slug: string | null;
  startTime: number | null;
  endTime: number | null;
  eventLogoUrl: string | null;
}

// Shaped identically to GameVideo — the existing VideoGallery/VideoDialog components accept
// an event's videos array unmodified.
export type EventVideo = GameVideo;

export interface EventNetwork {
  id: number;
  networkType: string | null;
  url: string;
}

export interface EventGameTile {
  igdbGameId: number;
  gameId: number | null;
  name: string | null;
  coverUrl: string | null;
  // Only set when gameId is set — combine with gameIdentifier({slug, uuid, name}) to link to
  // the local game's own details page.
  gameSlug: string | null;
  gameUuid: string | null;
}

export interface EventDetail extends EventSummary {
  igdbId: number;
  timeZone: string | null;
  description: string | null;
  liveStreamUrl: string | null;
  igdbUpdatedAt: number | null;
  videos: EventVideo[];
  networks: EventNetwork[];
  games: EventGameTile[];
}

// Toys-to-Life (LEGO Dimensions, Disney Infinity, amiibo): a line's packs are reference data
// seeded from the project's CSVs; only the ownership, rating, tags and notes are yours.
export interface ToysToLifeParentGame {
  name: string;
  igdbId: number;
  // Set only when the game is in your library (its page exists).
  slug: string | null;
  uuid: string | null;
  coverUrl: string | null;
}

export interface ToysToLifeLineGame {
  name: string;
  igdbId: number;
}

export interface ToysToLifeLine {
  slug: string;
  name: string;
  // The line's first game; null for amiibo, which has no one game.
  parentGame: ToysToLifeParentGame | null;
  // Every game its packs work with: the line's own, oldest first (Disney Infinity 1.0, 2.0,
  // 3.0), or for amiibo every game one works with, by name.
  games: ToysToLifeLineGame[];
  packCount: number;
  ownedCount: number;
  wishlistCount: number;
}

export interface ToysToLifeItemSummary {
  id: number;
  uuid: string;
  line: string;
  setNumber: string;
  name: string;
  packType: string;
  franchise: string | null;
  // amiibo's series (Super Smash Bros., Animal Crossing, ...).
  series: string | null;
  // Skylanders' element (Fire, Water, ..., Kaos) and variant (Legendary, Series 2, ...; null
  // for the standard figure); null for the other lines.
  element: string | null;
  variant: string | null;
  minifigures: string | null;
  // Only starter kits are tied to a platform.
  platformName: string | null;
  platformIgdbId: number | null;
  igdbId: number | null;
  // The game the pack works with: one of its line's games' igdbId; null for amiibo.
  gameIgdbId: number | null;
  // The IGDB ids of every game an amiibo works with; empty for the other lines.
  worksWithIgdbIds: number[];
  // The maker's model number on the toy (Disney Infinity's INF-1000001), or an amiibo's ID.
  modelNumber: string | null;
  imageUrl: string | null;
  // Like a game: both are true when you own one copy and want another.
  owned: boolean;
  wishlisted: boolean;
  rating: number | null;
}

export type ToysToLifeReleaseRegion =
  | "north_america"
  | "europe"
  | "japan"
  | "australia"
  | "worldwide";

export interface ToysToLifeReleaseDate {
  region: ToysToLifeReleaseRegion;
  // An ISO date, or just a year when that's all that's known.
  date: string;
}

// One copy of a pack you own or want; a pack can have several (sealed and opened, ...).
export interface ToysToLifeCopy {
  id: number;
  status: LibraryStatus;
  // What you paid (owned) or would pay (wishlisted), in your display currency.
  price: number | null;
  notes: string | null;
}

export interface ToysToLifeItemDetail extends ToysToLifeItemSummary {
  // owned/wishlisted follow from these.
  copies: ToysToLifeCopy[];
  summary: string | null;
  igdbUrl: string | null;
  // The official building instructions, offered as a one-click Manual link.
  manualUrl: string | null;
  releaseDates: ToysToLifeReleaseDate[];
  lineName: string;
  // Null for amiibo, which work with many games (worksWith).
  parentGame: ToysToLifeParentGame | null;
  // The games an amiibo works with, by platform; empty for the other lines.
  worksWith: ToysToLifeWorksWithGame[];
  tags: Tag[];
}

// A game an amiibo works with on one platform, and what it does there. slug/uuid are set when
// the game is in your library; igdbId is null when IGDB has no entry for it.
export interface ToysToLifeWorksWithGame {
  name: string;
  igdbId: number | null;
  platformName: string;
  platformIgdbId: number;
  usage: string | null;
  slug: string | null;
  uuid: string | null;
}

export interface ToysToLifeWorksWithItem extends ToysToLifeItemSummary {
  // What it does in the game (one per platform that says something different).
  usages: string[];
}

// The game page's section for a line whose toys each work with many games (amiibo).
export interface ToysToLifeWorksWithSection {
  line: string;
  lineName: string;
  items: ToysToLifeWorksWithItem[];
}

// The game page's Toys to Life section: its line's packs, with only the starter kits for the
// platforms you own the game on.
export interface ToysToLifeGameSection {
  line: string;
  lineName: string;
  items: ToysToLifeItemSummary[];
}

export interface ToysToLifeNote {
  id: number;
  itemId: number;
  body: string;
  createdAt: string;
  updatedAt: string;
}
