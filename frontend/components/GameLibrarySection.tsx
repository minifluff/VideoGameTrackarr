import { Fragment, useMemo, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import CheckIcon from "@mui/icons-material/Check";
import CloudDownloadIcon from "@mui/icons-material/CloudDownload";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import DriveFileMoveIcon from "@mui/icons-material/DriveFileMove";
import FavoriteIcon from "@mui/icons-material/Favorite";
import FavoriteBorderIcon from "@mui/icons-material/FavoriteBorder";
import SellOutlinedIcon from "@mui/icons-material/SellOutlined";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import Backdrop from "@mui/material/Backdrop";
import Box from "@mui/material/Box";
import CardContent from "@mui/material/CardContent";
import CardHeader from "@mui/material/CardHeader";
import Checkbox from "@mui/material/Checkbox";
import CircularProgress from "@mui/material/CircularProgress";
import FormControlLabel from "@mui/material/FormControlLabel";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import type {
  GameCategory,
  LibraryItem,
  LibraryStatus,
  MediaFormat,
  PlatformResponse,
  RegionResponse,
} from "../api/types";
import {
  useAddLibraryItem,
  useAddRom,
  useDeleteLibraryItem,
  useDeleteRom,
  useReplaceRom,
  useUpdateLibraryItem,
  useUpdateRomLabel,
} from "../hooks/useLibrary";
import { useUndoableAction } from "../hooks/useUndoableAction";
import { useUpdateGameVisibility } from "../hooks/useGames";
import { useGogInstallers, useGogStatus } from "../hooks/useIntegrations";
import { formatCurrency } from "../utils/currency";
import { conditionLabelKey } from "../utils/conditions";
import { isInCollection, whereaboutsLabelKey } from "../utils/whereabouts";
import { useWhereaboutsLine } from "../hooks/useWhereaboutsLine";
import { TOAST_OPTIONS } from "../utils/toastOptions";
import ConfirmDialog from "./ConfirmDialog";
import { EmptyLine, ListRow, Panel, Pill, RowAction, SectionAction } from "./Detail";
import GogInstallersDialog from "./GogInstallersDialog";
import LibraryItemDialog, { type LibraryItemFormValues, type RomChanges } from "./LibraryItemDialog";
import MoveLibraryItemDialog from "./MoveLibraryItemDialog";
import RomsDownloadDialog from "./RomsDownloadDialog";
import UploadedInstallersDialog from "./UploadedInstallersDialog";
import { showUndoToast } from "./UndoToast";

interface GameLibrarySectionProps {
  gameId: number;
  gameName?: string;
  libraryItems: LibraryItem[] | undefined;
  platforms: PlatformResponse[] | undefined;
  regions: RegionResponse[] | undefined;
  gameCategory?: GameCategory | null;
  hideFromPublic?: boolean;
}

const GameLibrarySection = ({
  gameId,
  gameName = "",
  libraryItems,
  platforms,
  regions,
  gameCategory,
  hideFromPublic = false,
}: GameLibrarySectionProps) => {
  const { t } = useTranslation();
  const addLibraryItem = useAddLibraryItem(gameId);
  const updateLibraryItem = useUpdateLibraryItem(gameId);
  const deleteLibraryItem = useDeleteLibraryItem(gameId);
  const updateVisibility = useUpdateGameVisibility(gameId);
  const addRom = useAddRom(gameId);
  const replaceRom = useReplaceRom(gameId);
  const updateRomLabel = useUpdateRomLabel(gameId);
  const deleteRom = useDeleteRom(gameId);
  // Installer downloads only exist for GOG-imported games, and uploaded
  // installers only for copies that take uploads — the query (and the row icon
  // below) only fires when a copy carries one of those. Same query key as the
  // dialog's installers section, so the two share one request.
  const hasGogItem = (libraryItems ?? []).some((item) => item.digitalStorefront === "GOG");
  // A copy an installer can be uploaded for: an owned Digital copy tagged
  // DRM-Free, or any owned Abandonware / Other copy (those formats have no
  // store flow, so any owned copy qualifies). Mirrors the backend gate in
  // gog_service._find_uploadable_library_item.
  const isUploadableItem = (item: LibraryItem) =>
    item.status === "owned" &&
    (item.format === "abandonware" ||
      item.format === "other" ||
      (item.format === "digital" && item.digitalStorefront === "DRM-Free"));
  const hasUploadableItem = (libraryItems ?? []).some(isUploadableItem);
  const { data: gogInstallers } = useGogInstallers(gameId, hasGogItem || hasUploadableItem);
  // Labels of the installers already downloaded to the NAS ("windows · en · 1.0"),
  // for the row icon's tooltip — empty while nothing has finished downloading.
  const downloadedGogInstallerLabels = useMemo(() => {
    const labels: string[] = [];
    for (const group of gogInstallers?.groups ?? []) {
      for (const installer of group.installers) {
        if (installer.files.some((file) => file.downloadState === "completed")) {
          labels.push(
            [installer.os, installer.language, installer.version ?? ""].filter(Boolean).join(" · ")
          );
        }
      }
    }
    return labels;
  }, [gogInstallers]);
  // Filenames of the installers uploaded for a DRM-Free copy, for the same icon.
  const uploadedInstallerNames = useMemo(
    () => (gogInstallers?.uploadedFiles ?? []).map((file) => file.filename ?? file.fileId),
    [gogInstallers]
  );
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStep, setUploadStep] = useState<{ current: number; total: number } | null>(null);
  // Moving an owned copy that holds a ROM to the Wishlist deletes the ROM (see
  // library_service.update_library_item) — confirmed first, unlike an ordinary move.
  const [moveConfirmItem, setMoveConfirmItem] = useState<LibraryItem | null>(null);
  // Restored from the pre-port tables: moving a copy to another game (or splitting it
  // into a new one) lives in its own dialog, separate from the owned/wishlist Move.
  const [transferItemId, setTransferItemId] = useState<number | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogItem, setDialogItem] = useState<LibraryItem | null>(null);
  const [dialogStatus, setDialogStatus] = useState<LibraryStatus>("owned");
  const [installersOpen, setInstallersOpen] = useState(false);
  // The copy whose ROM files the download dialog is showing, if any.
  const [romsDownloadItem, setRomsDownloadItem] = useState<LibraryItem | null>(null);
  // The uploaded-installers download dialog is game-level, like the GOG one —
  // the files live under the game, not under one copy.
  const [uploadedInstallersOpen, setUploadedInstallersOpen] = useState(false);
  // An owned GOG copy offers its offline installers once a GOG account is connected.
  const { data: gogStatus } = useGogStatus();
  const isGogCopy = (item: LibraryItem) =>
    item.status === "owned" && item.format === "digital" && item.digitalStorefront === "GOG";

  // Fork-only: Subscription is a first-class media format here (migration mf5ub5cr1ptn),
  // so it keeps its label where upstream's format list has no such entry.
  const formatLabels: Record<MediaFormat, string> = {
    physical: t("games.library.formatPhysical"),
    digital: t("games.library.formatDigital"),
    iso: t("games.library.formatIso"),
    rom: t("games.library.formatRom"),
    abandonware: t("games.library.formatAbandonware"),
    subscription: t("games.library.formatSubscription"),
    other: t("games.library.formatOther"),
  };

  // "collection"/"wishlist" phrases used inside toast/dialog sentences below.
  const statusPhrase: Record<LibraryStatus, string> = {
    owned: t("games.library.collectionPhrase"),
    wishlist: t("games.library.wishlistPhrase"),
  };

  // A wishlisted copy that's on sale: its own green line under the copy's details, with the
  // price, shop and discount spelled out rather than hidden in a tooltip.
  const renderSaleLine = (item: LibraryItem) => {
    if (item.status !== "wishlist" || !item.isOnSale) return null;
    return (
      <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 0.5, color: "success.main", fontWeight: 600 }}>
        <SellOutlinedIcon sx={{ fontSize: 15 }} />
        {t("games.library.onSaleLine", {
          price: formatCurrency(item.salePriceAmount ?? 0, item.salePriceCurrency ?? "USD"),
          shop: item.saleShopName ?? t("common.unknown"),
          cut: item.saleCut ?? 0,
        })}
      </Box>
    );
  };

  // "Physical" / "Digital: Steam" / "ISO" — a storefront only ever exists alongside a Digital
  // format (see LibraryItemDialog.tsx).
  const formatStorefrontLabel = (item: LibraryItem): string | null => {
    if (!item.format) return null;
    const label = formatLabels[item.format];
    return item.format === "digital" && item.digitalStorefront
      ? `${label}: ${item.digitalStorefront}`
      : label;
  };

  // A copy's own details on one line — "Humble Bundle · BLES-01234 · Shelf B" — each part
  // labelled by its tooltip, since the values alone don't say which is which.
  const renderCopyDetails = (item: LibraryItem) => {
    const parts = [
      { key: "purchasedFrom", value: item.purchasedFrom, label: t("games.library.purchasedFromLabel") },
      { key: "productCode", value: item.productCode, label: t("games.library.productCodeLabel") },
      { key: "location", value: item.location, label: t("games.library.locationLabel") },
    ].filter((part) => part.value);
    if (parts.length === 0) return null;
    return (
      <Box component="span" data-testid="copy-details" sx={{ display: "block" }}>
        {parts.map((part, index) => (
          <Fragment key={part.key}>
            {index > 0 ? " · " : null}
            <Tooltip title={part.label}>
              <Box component="span" aria-label={`${part.label}: ${part.value}`}>
                {part.value}
              </Box>
            </Tooltip>
          </Fragment>
        ))}
      </Box>
    );
  };

  const romNames = (item: LibraryItem) =>
    item.roms.map((rom) => (rom.label ? `${rom.label} (${rom.originalFilename})` : rom.originalFilename)).join(", ");

  const renderRomIcon = (item: LibraryItem) => {
    if (item.roms.length === 0) return null;
    const tooltip = t("games.library.romAttachedTooltip", { count: item.roms.length, name: romNames(item) });
    return (
      <Tooltip title={tooltip}>
        <Box component="span" aria-label={tooltip} sx={{ display: "inline-flex", alignItems: "center" }}>
          <SportsEsportsIcon fontSize="small" color={item.roms.some((rom) => rom.playable) ? "success" : "disabled"} />
          {item.roms.length > 1 ? (
            <Box component="span" sx={{ fontSize: 12, fontWeight: 500, ml: 0.25 }}>
              ×{item.roms.length}
            </Box>
          ) : null}
        </Box>
      </Tooltip>
    );
  };

  // The same gamepad icon as the ROM one, on a GOG copy whose installer is
  // already downloaded to the NAS — green, because a downloaded installer is
  // ready to send to this device (unlike a ROM, which can be unplayable). A
  // copy that takes uploads gets the same icon once an installer has been
  // uploaded for it.
  const renderGogInstallerIcon = (item: LibraryItem) => {
    const isGog = item.digitalStorefront === "GOG";
    if (isGog && downloadedGogInstallerLabels.length === 0) return null;
    if (!isGog && (!isUploadableItem(item) || uploadedInstallerNames.length === 0)) return null;
    const tooltip = isGog
      ? t("games.library.gogInstallerDownloadedTooltip", {
          count: downloadedGogInstallerLabels.length,
          name: downloadedGogInstallerLabels.join(", "),
        })
      : t("games.library.installerUploadedTooltip", {
          count: uploadedInstallerNames.length,
          name: uploadedInstallerNames.join(", "),
        });
    return (
      <Tooltip title={tooltip}>
        <Box component="span" aria-label={tooltip} sx={{ display: "inline-flex", alignItems: "center" }}>
          <SportsEsportsIcon fontSize="small" color="success" />
        </Box>
      </Tooltip>
    );
  };

  const { schedule: scheduleItemRemoval, isPending: isItemPending } =
    useUndoableAction<LibraryItem>({
      getId: (item) => item.id,
      onCommit: async (items) => {
        await Promise.all(items.map((item) => deleteLibraryItem.mutateAsync(item.id)));
      },
    });

  // Owned copies first, then the wishlist, as the two tables used to be; sold, traded and
  // lost copies after both, in their own muted "No longer in collection" group.
  const visibleItems = (libraryItems ?? [])
    .filter((item) => !isItemPending(item.id))
    .sort((a, b) => (a.status === b.status ? 0 : a.status === "owned" ? -1 : 1));
  const isGone = (item: LibraryItem) => item.status === "owned" && !isInCollection(item.whereabouts);
  const whereaboutsLine = useWhereaboutsLine();
  const copyGroups = [visibleItems.filter((item) => !isGone(item)), visibleItems.filter(isGone)];

  const handleAddClick = (status: LibraryStatus) => {
    setDialogStatus(status);
    setDialogItem(null);
    setDialogOpen(true);
  };

  const handleEditClick = (itemId: number) => {
    const item = libraryItems?.find((candidate) => candidate.id === itemId);
    if (!item) return;
    setDialogStatus(item.status);
    setDialogItem(item);
    setDialogOpen(true);
  };

  const handleRemove = (item: LibraryItem) => {
    const { undo } = scheduleItemRemoval([item]);
    showUndoToast(t("games.library.removedFromToast", { count: 1, phrase: statusPhrase[item.status] }), undo, 5000);
  };

  const handleTransferClick = (rowId: number) => {
    setTransferItemId(rowId);
  };

  const handleMoveClick = async (rowId: number, currentStatus: LibraryStatus, confirmed = false) => {
    const item = libraryItems?.find((candidate) => candidate.id === rowId);
    if (!item) return;
    const targetStatus: LibraryStatus = currentStatus === "owned" ? "wishlist" : "owned";
    if (targetStatus === "wishlist" && item.roms.length > 0 && !confirmed) {
      setMoveConfirmItem(item);
      return;
    }
    try {
      await updateLibraryItem.mutateAsync({ itemId: item.id, input: { status: targetStatus } });
      toast.success(
        t("games.library.moveSuccessToast", { phrase: statusPhrase[targetStatus] }),
        TOAST_OPTIONS
      );
    } catch (error) {
      console.error("Error moving game status:", error);
      toast.error(
        t("games.library.moveErrorToast", { phrase: statusPhrase[targetStatus] }),
        TOAST_OPTIONS
      );
    }
  };

  // Each ROM change is its own request, applied one at a time once the copy is saved (a new
  // copy only has an id after the create call returns). Removals go first so a replace-by-
  // remove-and-add never briefly holds both files.
  const applyRomChanges = async (itemId: number, changes: RomChanges): Promise<boolean> => {
    const uploads = [
      ...changes.replaced.map((change) => () =>
        replaceRom.mutateAsync({ romId: change.romId, file: change.file, onProgress: setUploadProgress })
      ),
      ...changes.added.map((change) => () =>
        addRom.mutateAsync({ itemId, file: change.file, label: change.label, onProgress: setUploadProgress })
      ),
    ];
    try {
      for (const romId of changes.removed) {
        await deleteRom.mutateAsync(romId);
      }
      for (const change of changes.relabelled) {
        await updateRomLabel.mutateAsync(change);
      }
      for (const [index, upload] of uploads.entries()) {
        setUploadStep({ current: index + 1, total: uploads.length });
        setUploadProgress(0);
        await upload();
      }
      return true;
    } catch (error) {
      console.error("Error saving ROM:", error);
      const detail = isAxiosError<{ detail?: string }>(error) ? error.response?.data?.detail : undefined;
      toast.error(
        typeof detail === "string"
          ? t("games.library.romSaveErrorDetailToast", { detail })
          : t("games.library.romSaveErrorToast"),
        TOAST_OPTIONS
      );
      return false;
    } finally {
      setUploadProgress(null);
      setUploadStep(null);
    }
  };

  const handleDialogSubmit = async (formValues: LibraryItemFormValues, romChanges: RomChanges) => {
    // null, not undefined: an update leaves out undefined fields, so clearing the region, the
    // rating board, the condition or a copy detail would otherwise never reach the server.
    const values = {
      ...formValues,
      regionId: formValues.regionId ?? null,
      ratingBoard: formValues.ratingBoard ?? null,
      condition: formValues.condition ?? null,
      purchasedFrom: formValues.purchasedFrom ?? null,
      productCode: formValues.productCode ?? null,
      location: formValues.location ?? null,
    };
    let savedItem: LibraryItem;
    try {
      if (dialogItem) {
        savedItem = await updateLibraryItem.mutateAsync({
          itemId: dialogItem.id,
          input: { ...values, status: dialogStatus },
        });
      } else {
        savedItem = await addLibraryItem.mutateAsync({ ...values, status: dialogStatus });
      }
    } catch (error) {
      console.error("Error saving library item:", error);
      toast.error(
        t("games.library.saveErrorToast", { phrase: statusPhrase[dialogStatus] }),
        TOAST_OPTIONS
      );
      return;
    }
    if (!(await applyRomChanges(savedItem.id, romChanges))) {
      // The copy (and whichever ROM changes did go through) is saved; the toast says to open
      // it again to retry the rest, which starts from what the server now actually holds.
      setDialogOpen(false);
      return;
    }
    toast.success(
      dialogItem
        ? t("games.library.updateSuccessToast", { phrase: statusPhrase[dialogStatus] })
        : t("games.library.addSuccessToast", { phrase: statusPhrase[dialogStatus] }),
      TOAST_OPTIONS
    );
    setDialogOpen(false);
  };

  const isMutating =
    addLibraryItem.isPending || updateLibraryItem.isPending || deleteLibraryItem.isPending;

  return (
    <>
      {isMutating && (
        <Backdrop
          sx={{ color: "#fff", zIndex: (theme) => theme.zIndex.modal + 1 }}
          open={isMutating}
        >
          <CircularProgress color="inherit" />
        </Backdrop>
      )}
      {/* The wrapping Card in GameDetails already carries id="library". The header
          matches the other detail sections (Tags, Addons, Notes): CardHeader title,
          with the actions in its action slot. */}
      <CardHeader
        title={t("games.library.title")}
        sx={{ pb: 1 }}
        action={
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={hideFromPublic}
                  onChange={(e) => updateVisibility.mutate(e.target.checked)}
                  size="small"
                />
              }
              label={t("games.library.hideFromPublicLabel")}
              sx={{ m: 0, whiteSpace: "nowrap" }}
            />
            <SectionAction
              icon={<AddIcon />}
              label={t("games.library.addCopy")}
              onClick={() => handleAddClick("owned")}
            />
          </Box>
        }
      />
      <CardContent sx={{ p: { xs: 1.5, sm: 2 }, pt: 1 }}>
        {visibleItems.length === 0 ? (
          <EmptyLine>{t("games.library.empty")}</EmptyLine>
        ) : (
          <>
          {copyGroups.map((items, groupIndex) =>
            items.length === 0 ? null : (
              <Fragment key={groupIndex}>
                {groupIndex === 1 ? (
                  <Typography variant="overline" color="text.secondary" component="div" sx={{ mt: copyGroups[0].length ? 2 : 0 }}>
                    {t("games.library.goneGroup")}
                  </Typography>
                ) : null}
                <Box sx={groupIndex === 1 ? { opacity: 0.7 } : undefined} data-testid={groupIndex === 1 ? "gone-copies" : undefined}>
                  <Panel>
                    {items.map((item) => {
                      const owned = item.status === "owned";
                      const whereabouts = owned ? whereaboutsLine(item) : null;
                      // Format, then a physical copy's case ("Steelbook", "+ Steelbook") and
                      // condition ("Like New").
                      const formatLine = [
                        formatStorefrontLabel(item),
                        item.format === "physical" && item.caseType !== "standard"
                          ? t(`games.library.caseTypeShort.${item.caseType}`)
                          : null,
                        item.format === "physical" && item.condition ? t(conditionLabelKey(item.condition)) : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const showGogInstallerIcon =
                        (item.digitalStorefront === "GOG" && downloadedGogInstallerLabels.length > 0) ||
                        (isUploadableItem(item) && uploadedInstallerNames.length > 0);
                      return (
                        <ListRow
                          key={item.id}
                          label={item.platformName ?? t("games.about.unknownPlatform")}
                          onClick={() => handleEditClick(item.id)}
                          title={item.platformName ?? t("games.about.unknownPlatform")}
                          subtitle={
                            <>
                              {formatLine || item.roms.length || showGogInstallerIcon ? (
                                <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                                  {formatLine}
                                  {renderRomIcon(item)}
                                  {renderGogInstallerIcon(item)}
                                </Box>
                              ) : null}
                              {item.edition ? <Box component="span" sx={{ display: "block" }}>{item.edition}</Box> : null}
                              {renderCopyDetails(item)}
                              {whereabouts ? (
                                <Box component="span" sx={{ display: "block" }} data-testid="copy-whereabouts">
                                  {whereabouts}
                                </Box>
                              ) : null}
                              {renderSaleLine(item)}
                            </>
                          }
                          trailing={
                            owned && item.whereabouts !== "in_collection" ? (
                              <Pill small tone={item.whereabouts === "loaned" ? "accent" : undefined}>
                                {t(whereaboutsLabelKey(item.whereabouts))}
                              </Pill>
                            ) : (
                              <Pill
                                small
                                tone={owned ? "owned" : "wishlist"}
                                icon={owned ? <CheckIcon /> : <FavoriteIcon />}
                                title={owned ? t("games.library.ownedChip") : t("games.library.wishlistChip")}
                              >
                                {/* Phone screens get just the colored symbol — the text returns
                                    from sm up, so the row keeps its full chip on wider screens. */}
                                <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
                                  {owned ? t("games.library.ownedChip") : t("games.library.wishlistChip")}
                                </Box>
                              </Pill>
                            )
                          }
                          actions={
                            <>
                              {gogStatus?.configured && isGogCopy(item) && (
                                <RowAction
                                  title={t("games.gogInstallers.openButton")}
                                  icon={<CloudDownloadIcon fontSize="small" />}
                                  onClick={() => setInstallersOpen(true)}
                                />
                              )}
                              {item.roms.length > 0 && (
                                <RowAction
                                  title={t("dialogs.libraryItem.romLabel")}
                                  icon={<CloudDownloadIcon fontSize="small" />}
                                  onClick={() => setRomsDownloadItem(item)}
                                />
                              )}
                              {isUploadableItem(item) && uploadedInstallerNames.length > 0 && (
                                <RowAction
                                  title={t("games.gogInstallers.installersHeading")}
                                  icon={<CloudDownloadIcon fontSize="small" />}
                                  onClick={() => setUploadedInstallersOpen(true)}
                                />
                              )}
                              <RowAction
                                title={owned ? t("table.moveToWishlist") : t("table.moveToCollection")}
                                icon={owned ? <FavoriteBorderIcon fontSize="small" /> : <CheckIcon fontSize="small" />}
                                onClick={() => void handleMoveClick(item.id, item.status)}
                              />
                              <RowAction
                                title={t("common.transfer")}
                                icon={<DriveFileMoveIcon fontSize="small" />}
                                onClick={() => handleTransferClick(item.id)}
                              />
                              <RowAction
                                title={t("common.remove")}
                                icon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                                onClick={() => handleRemove(item)}
                              />
                            </>
                          }
                        />
                      );
                    })}
                  </Panel>
                </Box>
              </Fragment>
            )
          )}
          </>
        )}

        <LibraryItemDialog
          open={dialogOpen}
          title={
            dialogItem
              ? t("games.library.updateDialogTitle", { phrase: statusPhrase[dialogStatus] })
              : t("games.library.addDialogTitle", { phrase: statusPhrase[dialogStatus] })
          }
          status={dialogStatus}
          showStatusToggle={dialogItem == null}
          onStatusChange={setDialogStatus}
          gameId={gameId}
          // Per-copy, not per-game: the Installers section belongs to the copy
          // being edited. A game with a GOG copy AND a Steam copy used to show
          // the GOG installers under the Steam copy too, because these were
          // game-level flags — now only the GOG copy's dialog shows them, and
          // only an uploadable copy's dialog shows the upload button. Adding a
          // new copy shows neither (it has no installers yet).
          showGogInstallers={dialogItem?.digitalStorefront === "GOG"}
          showInstallerUpload={dialogItem != null && isUploadableItem(dialogItem)}
          platforms={platforms ?? []}
          regions={regions ?? []}
          gameCategory={gameCategory}
          defaultValues={
            dialogItem
              ? {
                  platformId: dialogItem.platformId ?? undefined,
                  regionId: dialogItem.regionId ?? undefined,
                  format: dialogItem.format ?? "physical",
                  digitalStorefront: dialogItem.digitalStorefront ?? "",
                  ratingBoard: dialogItem.ratingBoard ?? undefined,
                  edition: dialogItem.edition ?? "",
                  price: dialogItem.price ?? undefined,
                  targetPrice: dialogItem.targetPrice ?? undefined,
                  trackForSales: dialogItem.trackForSales,
                  caseType: dialogItem.caseType,
                  condition: dialogItem.condition ?? undefined,
                  whereabouts: dialogItem.whereabouts,
                  whereaboutsTo: dialogItem.whereaboutsTo,
                  whereaboutsDate: dialogItem.whereaboutsDate,
                  soldPrice: dialogItem.soldPrice,
                  purchasedFrom: dialogItem.purchasedFrom ?? "",
                  productCode: dialogItem.productCode ?? "",
                  location: dialogItem.location ?? "",
                  notes: dialogItem.notes ?? "",
                  acquiredAt: dialogItem.acquiredAt ?? "",
                }
              : undefined
          }
          existingRoms={dialogItem?.roms ?? []}
          uploadProgress={uploadProgress}
          uploadStep={uploadStep}
          onClose={() => setDialogOpen(false)}
          onSubmit={(values, romChange) => void handleDialogSubmit(values, romChange)}
          submitLabel={dialogItem ? t("games.library.updateLabel") : t("common.add")}
        />
        <GogInstallersDialog
          open={installersOpen}
          gameId={gameId}
          gameName={gameName}
          onClose={() => setInstallersOpen(false)}
        />
        <RomsDownloadDialog
          open={romsDownloadItem != null}
          gameName={gameName}
          roms={romsDownloadItem?.roms ?? []}
          onClose={() => setRomsDownloadItem(null)}
        />
        <UploadedInstallersDialog
          open={uploadedInstallersOpen}
          gameId={gameId}
          gameName={gameName}
          files={gogInstallers?.uploadedFiles ?? []}
          onClose={() => setUploadedInstallersOpen(false)}
        />
        <ConfirmDialog
          open={moveConfirmItem != null}
          title={t("games.library.moveWithRomTitle")}
          description={
            moveConfirmItem?.roms.some((rom) => rom.saveStateCount > 0 || rom.hasInGameSave)
              ? t("games.library.moveWithRomAndSavesDescription", {
                  count: moveConfirmItem.roms.length,
                  name: romNames(moveConfirmItem),
                })
              : t("games.library.moveWithRomDescription", {
                  count: moveConfirmItem?.roms.length ?? 0,
                  name: moveConfirmItem ? romNames(moveConfirmItem) : "",
                })
          }
          confirmLabel={t("games.library.moveWithRomConfirm")}
          confirmColor="error"
          onClose={() => setMoveConfirmItem(null)}
          onConfirm={() => {
            const item = moveConfirmItem;
            setMoveConfirmItem(null);
            if (item) void handleMoveClick(item.id, item.status, true);
          }}
        />
        {transferItemId !== null && (
          <MoveLibraryItemDialog
            open={transferItemId !== null}
            onClose={() => setTransferItemId(null)}
            itemId={transferItemId}
            itemLabel=""
            currentGameId={gameId}
          />
        )}
      </CardContent>
    </>
  );
};

export default GameLibrarySection;
