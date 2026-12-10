import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { EmulationConfig, PlatformResponse, RegionResponse, RomFileSummary } from "../../api/types";
import LibraryItemDialog from "../LibraryItemDialog";

const emulationConfig: EmulationConfig = {
  emulatorjsVersion: "4.2.3",
  cores: [],
  allowedUploadExtensions: { rom: ["gba", "nes", "zip"], abandonware: ["zip"], iso: ["chd", "iso", "zip"] },
  maxUploadMb: 1,
  supportedPlatformSlugs: ["nes", "gba"],
};

const createRomDownloadLink = vi.fn();
vi.mock("../../api/library", () => ({
  createRomDownloadLink: (...args: unknown[]) => createRomDownloadLink(...args),
}));

const downloadFromUrl = vi.fn();
vi.mock("../../utils/download", () => ({
  downloadFromUrl: (...args: unknown[]) => downloadFromUrl(...args),
}));

vi.mock("../../hooks/useLibrary", () => ({
  useEmulationConfig: () => ({ data: emulationConfig }),
  useCopyValues: () => ({ data: undefined }),
}));

// The GOG Installers section inside the dialog reads these hooks; the stub data is
// swapped per test (undefined = no installers, so the section stays hidden).
let gogInstallersData: import("../../api/integrations").GogInstallers | undefined;
const queueGogDownload = vi.fn();
const downloadGogInstaller = vi.fn();
const gogFileLink = vi.fn();
vi.mock("../../hooks/useIntegrations", () => ({
  useGogInstallers: () => ({ data: gogInstallersData, isError: false }),
  useQueueGogInstallerDownload: () => ({ mutateAsync: queueGogDownload, isPending: false }),
  useDownloadGogInstaller: () => ({ mutateAsync: downloadGogInstaller, isPending: false }),
  useGogInstallerFileLink: () => ({ mutateAsync: gogFileLink, isPending: false }),
  useUploadGogInstaller: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteGogInstaller: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const nesRom: RomFileSummary = {
  id: 7,
  label: null,
  originalFilename: "Game (USA).nes",
  sizeBytes: 40976,
  extension: "nes",
  isArchive: false,
  playable: true,
  core: "fceumm",
  unplayableReason: null,
  missingBiosSystem: null,
  isolated: false,
  saveStateCount: 0,
  hasInGameSave: false,
};

const noChanges = { added: [], replaced: [], relabelled: [], removed: [] };

const platforms: PlatformResponse[] = [
  { id: 1, igdbId: 6, name: "PC (Microsoft Windows)", slug: "win", abbreviation: "PC", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
  { id: 2, igdbId: 48, name: "Sony PlayStation 4", slug: "ps4", abbreviation: "PS4", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
  { id: 3, igdbId: 18, name: "Nintendo Entertainment System", slug: "nes", abbreviation: "NES", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
];

const regions: RegionResponse[] = [{ id: 1, name: "Worldwide" }];

describe("LibraryItemDialog", () => {
  it("shows Digital Storefront always (even before platform/format selection)", async () => {
    const user = userEvent.setup();
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    // Storefront field is always visible now — even before platform/format are picked
    expect(screen.getByLabelText("Digital Storefront")).toBeInTheDocument();

    await user.click(screen.getByLabelText("Platform *"));
    await user.click(await screen.findByRole("option", { name: "PC (Microsoft Windows)" }));

    await user.click(screen.getByRole("radio", { name: "Digital" }));

    expect(await screen.findByLabelText("Digital Storefront")).toBeInTheDocument();
  });

  it("offers the full known storefronts — including DRM-Free — before a platform is picked", async () => {
    const user = userEvent.setup();
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    await user.click(screen.getByLabelText("Digital Storefront"));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Steam",
      "GOG",
      "Epic Games Store",
      "Ubisoft Connect",
      "EA App",
      "Battle.net",
      "Microsoft Store",
      "itch.io",
      "DRM-Free",
      "PlayStation Store",
      "Xbox Store",
      "Google Play",
      "App Store",
    ]);

    await user.click(screen.getByRole("option", { name: "DRM-Free" }));
    expect(screen.getByLabelText("Digital Storefront")).toHaveValue("DRM-Free");
  });

  it("clearing the Digital Storefront with the X empties the field", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ format: "digital", platformId: 1, digitalStorefront: "GOG" }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitLabel="Save"
      />
    );

    const input = screen.getByLabelText("Digital Storefront");
    expect(input).toHaveValue("GOG");

    // Several Autocompletes in this dialog have a Clear button — scope to the
    // storefront field's own one.
    const storefrontRoot = input.closest(".MuiAutocomplete-root");
    expect(storefrontRoot).not.toBeNull();
    await user.click(within(storefrontRoot as HTMLElement).getByLabelText("Clear"));
    expect(input).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalled();
    expect(onSubmit.mock.calls[0][0].digitalStorefront).toBeUndefined();
  });

  it("shows and submits the acquired date", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ format: "digital", platformId: 1, acquiredAt: "2022-03-11" }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitLabel="Save"
      />
    );

    expect(screen.getByLabelText("Acquired date")).toHaveValue("2022-03-11");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalled();
    expect(onSubmit.mock.calls[0][0].acquiredAt).toBe("2022-03-11");
  });

  it("clearing the acquired date submits null", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ format: "digital", platformId: 1, acquiredAt: "2022-03-11" }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitLabel="Save"
      />
    );

    const input = screen.getByLabelText("Acquired date");
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalled();
    expect(onSubmit.mock.calls[0][0].acquiredAt).toBeNull();
  });

  it("defaults the acquired date to today for a new copy", async () => {
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    expect(screen.getByLabelText("Acquired date")).toHaveValue(today);

    // The Acquired date field sits after Notes, at the bottom of the dialog.
    const notesLabel = screen.getByLabelText("Notes");
    const acquiredLabel = screen.getByLabelText("Acquired date");
    const position = notesLabel.compareDocumentPosition(acquiredLabel);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows Digital Storefront when format is picked before platform", async () => {
    const user = userEvent.setup();
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    await user.click(screen.getByRole("radio", { name: "Digital" }));

    await user.click(screen.getByLabelText("Platform *"));
    await user.click(await screen.findByRole("option", { name: "PC (Microsoft Windows)" }));

    expect(await screen.findByLabelText("Digital Storefront")).toBeInTheDocument();
  });

  it("shows Digital Storefront when editing an existing PC/Digital item", async () => {
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ platformId: 1, format: "digital" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Update"
      />
    );

    expect(await screen.findByLabelText("Digital Storefront")).toBeInTheDocument();
  });

  it("shows Case and Condition only while Format is Physical", async () => {
    const user = userEvent.setup();
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    // Digital is the default format, so Case and Condition start hidden.
    expect(screen.getByRole("radio", { name: "Digital" })).toBeChecked();
    expect(screen.queryByLabelText("Case")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Condition")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Physical" }));
    expect(screen.getByLabelText("Case")).toBeInTheDocument();
    expect(screen.getByLabelText("Condition")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Digital" }));
    expect(screen.queryByLabelText("Case")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Condition")).not.toBeInTheDocument();
  });

  it("clears a saved Condition, Region and Rating board back to None, and submits them as null", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ platformId: 2, format: "physical", condition: "good", regionId: 1, ratingBoard: "esrb" }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitLabel="Update"
      />
    );

    const condition = () => screen.getByRole("combobox", { name: "Condition" });
    expect(condition()).toHaveTextContent("Good");
    await user.click(condition());
    await user.click(screen.getByRole("option", { name: "None" }));
    // It stays None rather than snapping back to the saved Good.
    expect(condition()).toHaveTextContent("None");

    const region = () => screen.getByRole("combobox", { name: "Region" });
    expect(region()).toHaveValue("Worldwide");
    await user.click(region());
    await user.click(screen.getByRole("option", { name: "None" }));
    // The None entry is what's shown now, not the saved Worldwide snapping back.
    expect(region()).toHaveValue("None");

    const ratingBoard = () => screen.getByRole("combobox", { name: "Rating Board" });
    await user.click(ratingBoard());
    await user.click(screen.getByRole("option", { name: "None" }));

    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ condition: null, regionId: null, ratingBoard: null }),
      noChanges
    );
  });

  it("lists Digital before Physical in the Format options", () => {
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    const group = screen.getByRole("radiogroup", { name: "format" });
    const names = within(group)
      .getAllByRole("radio")
      .map((radio) => radio.closest("label")?.textContent);
    expect(names).toEqual([
      "Digital",
      "Physical",
      "ISO",
      "ROM",
      "Abandonware",
      "Subscription",
      "Other",
    ]);
  });

  it("always shows Edition and Notes fields", () => {
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    expect(screen.getByLabelText("Edition")).toBeInTheDocument();
    expect(screen.getByLabelText("Notes")).toBeInTheDocument();
  });

  it("shows the ROM upload field only for owned ROM, Abandonware and ISO copies", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    expect(screen.queryByText("ROM files")).not.toBeInTheDocument();
    for (const format of ["ROM", "Abandonware", "ISO"]) {
      await user.click(screen.getByRole("radio", { name: format }));
      expect(screen.getByText("ROM files")).toBeInTheDocument();
    }
    await user.click(screen.getByRole("radio", { name: "Digital" }));
    expect(screen.queryByText("ROM files")).not.toBeInTheDocument();

    rerender(
      <LibraryItemDialog
        open
        title="Add game to your wishlist"
        status="wishlist"
        platforms={platforms}
        regions={regions}
        defaultValues={{ platformId: 3, format: "rom" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );
    expect(screen.queryByText("ROM files")).not.toBeInTheDocument();
  });

  const renderRomDialog = (props: Partial<Parameters<typeof LibraryItemDialog>[0]> = {}) => {
    const onSubmit = vi.fn();
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ platformId: 3, format: "rom" }}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        submitLabel="Update"
        {...props}
      />
    );
    return onSubmit;
  };

  it("passes the chosen ROM files, with labels, to onSubmit", async () => {
    const user = userEvent.setup();
    const onSubmit = renderRomDialog({ submitLabel: "Add" });

    const usa = new File(["NES"], "usa.nes");
    const japan = new File(["NES"], "japan.nes");
    await user.upload(screen.getByTestId("rom-file-input"), [usa, japan]);
    expect(screen.getByText(/Selected: usa\.nes/)).toBeInTheDocument();
    expect(screen.getByText(/Selected: japan\.nes/)).toBeInTheDocument();
    await user.type(screen.getAllByRole("textbox", { name: "Label (optional)" })[0], " USA ");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ format: "rom" }), {
      ...noChanges,
      added: [
        { file: usa, label: "USA" },
        { file: japan, label: null },
      ],
    });
  });

  it("blocks saving a ROM with a disallowed extension or over the size limit", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const onSubmit = renderRomDialog({ submitLabel: "Add" });

    await user.upload(screen.getByTestId("rom-file-input"), new File(["x"], "virus.exe"));
    expect(screen.getByText(/This file type isn't allowed for this format/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    // Dropping the bad file unblocks saving again.
    await user.click(screen.getAllByRole("button", { name: "Cancel" })[0]);
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();

    await user.upload(screen.getByTestId("rom-file-input"), new File([new Uint8Array(1024 * 1024 + 1)], "big.nes"));
    expect(screen.getByText(/larger than the 1 MB upload limit/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows each existing ROM and can remove, replace and relabel them separately", async () => {
    const user = userEvent.setup();
    const second: RomFileSummary = { ...nesRom, id: 8, label: "Japan", originalFilename: "Game (J).nes" };
    const onSubmit = renderRomDialog({ existingRoms: [nesRom, second] });

    const first = within(screen.getByTestId("rom-row-7"));
    const other = within(screen.getByTestId("rom-row-8"));
    expect(first.getByText(/Game \(USA\)\.nes/)).toBeInTheDocument();
    expect(first.getByText("Playable in browser")).toBeInTheDocument();
    expect(other.getByRole("textbox", { name: "Label (optional)" })).toHaveValue("Japan");
    expect(screen.getByRole("button", { name: "Add another ROM" })).toBeInTheDocument();

    await user.click(first.getByRole("button", { name: "Remove ROM" }));
    expect(first.getByText("The ROM will be removed when you save.")).toBeInTheDocument();
    await user.click(other.getByRole("button", { name: "Replace ROM" }));
    const replacement = new File(["NES"], "Game (J) Rev 1.nes");
    await user.upload(screen.getByTestId("rom-file-input"), replacement);
    expect(other.getByText(/Replacing with: Game \(J\) Rev 1\.nes/)).toBeInTheDocument();
    await user.clear(other.getByRole("textbox", { name: "Label (optional)" }));
    await user.type(other.getByRole("textbox", { name: "Label (optional)" }), "Japan Rev 1");
    await user.click(screen.getByRole("button", { name: "Update" }));

    expect(onSubmit).toHaveBeenCalledWith(expect.anything(), {
      added: [],
      removed: [7],
      replaced: [{ romId: 8, file: replacement }],
      relabelled: [{ romId: 8, label: "Japan Rev 1" }],
    });
  });

  it("explains a ROM that needs a BIOS", () => {
    renderRomDialog({
      existingRoms: [{ ...nesRom, playable: false, unplayableReason: "missing_bios", missingBiosSystem: "lynx" }],
    });

    expect(screen.getByText(/needs a BIOS file \(Settings → Emulation\)/)).toBeInTheDocument();
  });

  it("warns that changing the format away from ROM deletes every attached ROM", async () => {
    const user = userEvent.setup();
    const onSubmit = renderRomDialog({ existingRoms: [nesRom, { ...nesRom, id: 8, originalFilename: "b.nes" }] });

    expect(screen.queryByText(/will be deleted when you save/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Physical" }));
    expect(screen.getByText(/This copy's 2 ROMs \(Game \(USA\)\.nes, b\.nes\) will be deleted/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ format: "physical" }), noChanges);
  });

  it("warns that replacing or removing a ROM deletes only that ROM's saves", async () => {
    const user = userEvent.setup();
    renderRomDialog({
      existingRoms: [
        { ...nesRom, saveStateCount: 2, hasInGameSave: true },
        { ...nesRom, id: 8, originalFilename: "b.nes", saveStateCount: 3 },
      ],
    });

    const warning = /^2 save states and in-game save will be deleted/;
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    const first = within(screen.getByTestId("rom-row-7"));
    await user.click(first.getByRole("button", { name: "Replace ROM" }));
    await user.upload(screen.getByTestId("rom-file-input"), new File(["NES"], "Other.nes"));
    expect(screen.getByText(warning)).toBeInTheDocument();
    await user.click(first.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    await user.click(first.getByRole("button", { name: "Remove ROM" }));
    expect(screen.getByText(warning)).toBeInTheDocument();
    await user.click(within(screen.getByTestId("rom-row-8")).getByRole("button", { name: "Remove ROM" }));
    expect(screen.getByText(/^5 save states and in-game save will be deleted/)).toBeInTheDocument();
  });

  it("locks the dialog and shows progress while a ROM uploads", () => {
    render(
      <LibraryItemDialog
        open
        title="Add game to your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        defaultValues={{ platformId: 3, format: "rom" }}
        uploadProgress={0.42}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    expect(screen.getByText("Uploading… 42%")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });

  it("says which upload is in flight when several ROMs are sent", () => {
    renderRomDialog({ uploadProgress: 0.5, uploadStep: { current: 2, total: 3 } });

    expect(screen.getByText("Uploading 2 of 3… 50%")).toBeInTheDocument();
  });

  it("shows a note instead of upload controls for a platform ROMs aren't supported on", () => {
    renderRomDialog({
      defaultValues: { platformId: 2, format: "iso" },
      existingRoms: [{ ...nesRom, playable: false, unplayableReason: "unsupported_platform" }],
    });

    expect(screen.getByText(/ROMs aren't supported for Sony PlayStation 4/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add another ROM" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Replace ROM" })).not.toBeInTheDocument();
    // An already-stored ROM can still be downloaded or removed.
    expect(screen.getByRole("button", { name: "Download ROM" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove ROM" })).toBeInTheDocument();
  });

  it("drops picked files if the platform is switched to an unsupported one", async () => {
    const user = userEvent.setup();
    const onSubmit = renderRomDialog({ submitLabel: "Add" });

    await user.upload(screen.getByTestId("rom-file-input"), new File(["NES"], "game.nes"));
    await user.click(screen.getByRole("combobox", { name: /Platform/ }));
    await user.click(await screen.findByRole("option", { name: "Sony PlayStation 4" }));
    expect(screen.queryByText(/Selected: game\.nes/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ platformId: 2 }), noChanges);
  });

  it("puts Download ROM between Replace ROM and Remove ROM, and downloads through a signed link", async () => {
    const user = userEvent.setup();
    createRomDownloadLink.mockResolvedValue("/api/roms/7/content/tok/Game%20(USA).nes");
    renderRomDialog({ existingRoms: [nesRom] });

    const row = within(screen.getByTestId("rom-row-7"));
    const labels = row.getAllByRole("button").map((button) => button.textContent);
    expect(labels).toEqual(["Replace ROM", "Download ROM", "Remove ROM"]);
    await user.click(row.getByRole("button", { name: "Download ROM" }));

    expect(createRomDownloadLink).toHaveBeenCalledWith(7);
    expect(downloadFromUrl).toHaveBeenCalledWith(expect.stringMatching(/\/api\/roms\/7\/content\/tok\//));
  });

  it("shows the GOG Installers section at the bottom when the game has a GOG copy", () => {
    gogInstallersData = {
      gameId: 1,
      gogProductId: 1207658695,
      groups: [
        {
          productId: 1207658695,
          title: "The Witcher 3",
          installers: [
            {
              id: "installer_windows_en",
              os: "windows",
              language: "en",
              version: "1.32",
              totalSize: 20,
              files: [
                {
                  id: "en1installer0",
                  size: 20,
                  downloadState: "not_downloaded",
                  downloadedBytes: 0,
                  downloadError: null,
                  filename: null,
                },
              ],
            },
          ],
        },
      ],
      uploadedFiles: [],
    };
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        gameId={1}
        showGogInstallers
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Update"
      />
    );

    expect(screen.getByText("GOG Installers")).toBeInTheDocument();
    expect(screen.getByText("The Witcher 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download to server" })).toBeInTheDocument();
  });

  it("hides the GOG Installers section without a GOG copy", () => {
    gogInstallersData = undefined;
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="owned"
        platforms={platforms}
        regions={regions}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Update"
      />
    );

    expect(screen.queryByText("GOG Installers")).not.toBeInTheDocument();
  });

  it("shows Track for sales on a digital Switch row", () => {
    const switchPlatforms: PlatformResponse[] = [
      ...platforms,
      { id: 4, igdbId: 130, name: "Nintendo Switch", slug: "switch", abbreviation: "Switch", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
    ];
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="wishlist"
        platforms={switchPlatforms}
        regions={regions}
        defaultValues={{ platformId: 4, format: "digital" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Update"
      />
    );

    expect(screen.getByLabelText("Track for sales")).toBeInTheDocument();
  });

  it("checks Track for sales by default on a new digital Switch wishlist row", () => {
    const switchPlatforms: PlatformResponse[] = [
      ...platforms,
      { id: 4, igdbId: 130, name: "Nintendo Switch", slug: "switch", abbreviation: "Switch", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
    ];
    render(
      <LibraryItemDialog
        open
        title="Add game to your wishlist"
        status="wishlist"
        platforms={switchPlatforms}
        regions={regions}
        defaultValues={{ platformId: 4, format: "digital" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    expect(screen.getByLabelText("Track for sales")).toBeChecked();
  });

  it("keeps Track for sales off when editing a wishlist row that was untracked", () => {
    const switchPlatforms: PlatformResponse[] = [
      ...platforms,
      { id: 4, igdbId: 130, name: "Nintendo Switch", slug: "switch", abbreviation: "Switch", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
    ];
    render(
      <LibraryItemDialog
        open
        title="Update game in your wishlist"
        status="wishlist"
        platforms={switchPlatforms}
        regions={regions}
        defaultValues={{ platformId: 4, format: "digital", trackForSales: false }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Update"
      />
    );

    expect(screen.getByLabelText("Track for sales")).not.toBeChecked();
  });

  it("keeps the user's choice when they uncheck Track for sales", async () => {
    const user = userEvent.setup();
    const switchPlatforms: PlatformResponse[] = [
      ...platforms,
      { id: 4, igdbId: 130, name: "Nintendo Switch", slug: "switch", abbreviation: "Switch", gameCount: 0, spineTemplateUrl: null, caseHeightMm: null, caseSpineMm: null, spineColor: null, spineIcon: null, spineIconUrl: null },
    ];
    render(
      <LibraryItemDialog
        open
        title="Add game to your wishlist"
        status="wishlist"
        platforms={switchPlatforms}
        regions={regions}
        defaultValues={{ platformId: 4, format: "digital" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Add"
      />
    );

    const checkbox = screen.getByLabelText("Track for sales");
    expect(checkbox).toBeChecked();
    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
  });

  it("hides Track for sales on a digital NES row", () => {
    render(
      <LibraryItemDialog
        open
        title="Update game in your collection"
        status="wishlist"
        platforms={platforms}
        regions={regions}
        defaultValues={{ platformId: 3, format: "digital" }}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        submitLabel="Update"
      />
    );

    expect(screen.queryByLabelText("Track for sales")).not.toBeInTheDocument();
  });
});
