import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createMockBackend, type MockBackend } from "./api/mock";
import { App } from "./App";

let backend: MockBackend | null = null;

function start(options: Parameters<typeof createMockBackend>[0] = {}) {
  backend = createMockBackend({ tick: false, ...options });
  render(<App backend={backend} />);
  return backend;
}

afterEach(() => {
  backend?.dispose();
  backend = null;
});

describe("the timeline", () => {
  it("shows the library by day, and a day's circle selects the whole day", async () => {
    const user = userEvent.setup();
    start();
    expect(await screen.findByRole("heading", { level: 1, name: "Timeline" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "November 2026" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Saturday 28 November" })).toBeInTheDocument();

    const day = screen.getByRole("button", { name: "Select all 9 items of Saturday 28 November" });
    await user.click(day);

    expect(screen.getByText("9 selected")).toBeInTheDocument();
    expect(screen.getByText(/^from Saturday 28 November/)).toBeInTheDocument();
    expect(screen.getByText("9 items · 9 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add to album/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deselect all 9 items of Saturday 28 November" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Clear the selection" }));
    expect(screen.queryByText("9 selected")).not.toBeInTheDocument();
  });

  it("selects an item by its circle and a range with Shift", async () => {
    const user = userEvent.setup();
    start();
    const checks = await screen.findAllByRole("button", { name: /^Select the (photo|video) of / });
    await user.click(checks[0]!);
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.keyboard("{Shift>}");
    await user.click(checks[3]!);
    await user.keyboard("{/Shift}");
    expect(screen.getByText("4 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select all 9 items of Saturday 28 November" })).toHaveAttribute(
      "aria-pressed",
      "mixed",
    );
  });

  it("adds the selection to a new album named after the day", async () => {
    const user = userEvent.setup();
    start();
    await user.click(await screen.findByRole("button", { name: "Select all 9 items of Saturday 28 November" }));
    await user.click(screen.getByRole("button", { name: /Add to album/ }));
    const picker = screen.getByRole("dialog", { name: "Add to album" });
    expect(within(picker).getByText("Add 9 items to")).toBeInTheDocument();
    await user.click(within(picker).getByRole("option", { name: /^New album/ }));
    expect(await screen.findByText("Added 9 items to 28 November 2026")).toBeInTheDocument();
    expect(screen.queryByText("9 selected")).not.toBeInTheDocument();
  });

  it("groups by month from the sort menu, and a month's circle selects the whole month", async () => {
    const user = userEvent.setup();
    const mock = start();
    const shown = await mock.timeline({ sort: "taken", order: "desc", show: "all", album: null });
    const november = shown.groups
      .filter((group) => group.day?.startsWith("2026-11"))
      .reduce((sum, group) => sum + group.items.length, 0);
    expect(shown.groups.filter((group) => group.day?.startsWith("2026-11")).length).toBeGreaterThan(1);

    await user.click(await screen.findByRole("button", { name: "Sort: Date taken, Newest first" }));
    await user.click(screen.getByRole("menuitemradio", { name: "Month" }));

    const month = await screen.findByRole("button", { name: `Select all ${november} items of November 2026` });
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Saturday 28 November" })).not.toBeInTheDocument();
    expect((await mock.settings()).groupBy).toBe("month");

    await user.click(month);
    expect(screen.getByText(`${november} selected`)).toBeInTheDocument();
    expect(screen.getByText("from November 2026")).toBeInTheDocument();
    expect(screen.getByText(`${november} items · ${november} selected`)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Add to album/ }));
    const picker = screen.getByRole("dialog", { name: "Add to album" });
    await user.click(within(picker).getByRole("option", { name: /^New album/ }));
    expect(await screen.findByText(`Added ${november} items to November 2026`)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sort: Date taken, Newest first" }));
    await user.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(await screen.findByRole("heading", { name: "Saturday 28 November" })).toBeInTheDocument();
  });

  it("groups only while sorted by a date", async () => {
    const user = userEvent.setup();
    start({ settings: { groupBy: "month", sort: "name", order: "asc" } });
    await user.click(await screen.findByRole("button", { name: "Sort: Name, A to Z" }));
    expect(screen.getByRole("menuitemradio", { name: "Month" })).toBeDisabled();
    expect(screen.getByRole("menuitemradio", { name: "Month" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("heading", { name: "November 2026" })).not.toBeInTheDocument();
  });
});

describe("moving", () => {
  it("moves the selection into a folder, says where, and that they are there already", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: "Select all 9 items of Saturday 28 November" }));
    await user.click(screen.getByRole("button", { name: "Move to…" }));
    expect(await screen.findByText("Moved 9 items to C:\\Users\\Anna\\Pictures\\Sorted")).toBeInTheDocument();
    expect(screen.queryByText("9 selected")).not.toBeInTheDocument();
    // Still in the library: the folder they are in now is an album of its own.
    const albums = await mock.albums();
    expect(albums.folders.find((album) => album.name === "Sorted")?.itemCount).toBe(9);

    await user.click(await screen.findByRole("button", { name: "Select all 9 items of Saturday 28 November" }));
    await user.click(screen.getByRole("button", { name: "Move to…" }));
    expect(await screen.findByText("Already in C:\\Users\\Anna\\Pictures\\Sorted")).toBeInTheDocument();
  });
});

describe("settings", () => {
  it("switches the language at once", async () => {
    const user = userEvent.setup();
    start();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /^Deutsch/ }));

    expect(await screen.findByRole("heading", { level: 1, name: "Einstellungen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Zeitachse/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^Deutsch/ })).toHaveAttribute("aria-checked", "true");
    expect(document.documentElement.lang).toBe("de");

    await user.click(screen.getByRole("button", { name: /Zeitachse/ }));
    expect(await screen.findByRole("heading", { name: "Samstag, 28. November" })).toBeInTheDocument();
  });

  it("paints the theme chosen and tells the title bar", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("radio", { name: "Paper" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    await screen.findByRole("radio", { name: "Paper", checked: true });
    expect(mock.windowTheme).toBe("light");
  });

  it("lets the title bar follow Windows while the theme is Same as Windows", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("radio", { name: "Paper" }));
    await screen.findByRole("radio", { name: "Paper", checked: true });
    await user.click(screen.getByRole("radio", { name: "Same as Windows" }));
    await screen.findByRole("radio", { name: "Same as Windows", checked: true });
    expect(mock.windowTheme).toBeNull();
  });
});

describe("from phone", () => {
  it("asks to turn receiving on, then shows the code, what a phone sends and the week's deliveries", async () => {
    const user = userEvent.setup();
    start();
    await user.click(await screen.findByRole("button", { name: "From phone" }));
    expect(await screen.findByRole("heading", { level: 1, name: "From phone" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Send from your phone to this PC" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Receive from the phone" })).toHaveAttribute("aria-checked", "false");
    // The week's deliveries, the files a phone chose at once.
    expect(screen.getByText("· 12 photos, 2 videos and 3 files")).toBeInTheDocument();
    expect(screen.getByText("· 2 files and 1 program waiting")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "setup.exe waits for you" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "1 program waiting" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Turn on receiving" }));
    // While a phone sends, the code folds into one line.
    expect(await screen.findByText("Receiving on")).toBeInTheDocument();
    expect(screen.getByText("iPhone is sending 6 files")).toBeInTheDocument();
    expect(screen.getByText(/^2 of 6 · /)).toBeInTheDocument();
    expect(screen.getAllByText("Concert tickets.pdf").length).toBeGreaterThan(0);
    expect(screen.getByText("Files go to Downloads › From phone and show up in Files. The phone’s page has to stay open until it is done.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the code" }));
    expect(screen.getByRole("img", { name: "Code that opens Gallery’s page on the phone" })).toBeInTheDocument();
    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("192.168.1.23:27330")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Phone can’t connect?" }));
    const help = screen.getByRole("dialog", { name: "If the phone can’t connect" });
    expect(within(help).getByText("One network for both")).toBeInTheDocument();
    expect(within(help).getByText("192.168.1.23:27330")).toBeInTheDocument();
    await user.click(within(help).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Receive from the phone" }));
    expect(await screen.findByRole("heading", { name: "Send from your phone to this PC" })).toBeInTheDocument();
  });

  it("keeps a program a phone sent only when asked, and a file deleted leaves the list", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: "From phone" }));
    const held = await screen.findByRole("group", { name: "setup.exe waits for you" });
    await user.click(within(held).getByRole("button", { name: "Keep…" }));
    const dialog = screen.getByRole("dialog", { name: "Keep setup.exe?" });
    expect(within(dialog).getByText(/sent from an Android phone on this network/)).toBeInTheDocument();
    expect(within(dialog).getByText(/goes to Downloads › From phone/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(await screen.findByText("setup.exe is in Files now.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("group", { name: "setup.exe waits for you" })).not.toBeInTheDocument());
    expect((await mock.files()).files.some((file) => file.name === "setup.exe")).toBe(true);

    await user.click(screen.getByRole("button", { name: /Boarding pass\.pdf/ }));
    expect(mock.filesOpened.length).toBe(1);
    await mock.recycleFiles(["Boarding pass.pdf"]);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Boarding pass\.pdf/ })).not.toBeInTheDocument());
    expect(screen.getByText("· 12 photos, 2 videos and 2 files")).toBeInTheDocument();
  });

  it("says the phone's hotspot is public, and in German", async () => {
    const user = userEvent.setup();
    start({ language: "de", receive: { on: true, network: "hotspot" } });
    await user.click(await screen.findByRole("button", { name: "Vom Handy" }));
    expect(await screen.findByText("Empfang an")).toBeInTheDocument();
    expect(screen.getByText("iPhone sendet 6 Dateien")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Code zeigen" }));
    expect(screen.getByText("Anna’s iPhone")).toBeInTheDocument();
    expect(screen.getByText("WLAN · Windows behandelt es als öffentlich")).toBeInTheDocument();
    expect(screen.getByText("Empfängt", { selector: ".receive-chip" })).toBeInTheDocument();
  });

  it("sets a password in Settings, which the page then mentions", async () => {
    const user = userEvent.setup();
    start({ receive: { on: true } });
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("group", { name: "Everything else" })).toHaveTextContent(
      "C:\\Users\\Anna\\Downloads\\From phone",
    );
    const ask = await screen.findByRole("switch", { name: "Ask for a password" });
    expect(ask).toHaveAttribute("aria-checked", "false");
    await user.click(ask);
    const field = screen.getByPlaceholderText("Password");
    expect(field).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await user.type(field, "girasole-27");
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(field).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Phones now give this password once.")).toBeInTheDocument();
    expect(screen.getByText("A password is set. Type a new one to change it.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^From phone/ }));
    await user.click(await screen.findByRole("button", { name: "Show the code" }));
    expect(screen.getByText("The phone asks for the password once.")).toBeInTheDocument();
  });

  it("says once that closing leaves Gallery in the notification area", async () => {
    const user = userEvent.setup();
    const mock = start();
    await screen.findByRole("heading", { level: 1, name: "Timeline" });
    mock.requestClose();
    const hint = await screen.findByRole("dialog", { name: "Gallery stays in the notification area" });
    await user.click(within(hint).getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await expect.poll(() => mock.windowHidden).toBe(true);
    expect((await mock.settings()).closeHintShown).toBe(true);
    expect(mock.quitCalled).toBe(false);
    expect((await mock.startupState()).enabled).toBe(false);
  });

  it("offers once, unticked, to start with Windows when the window first closes", async () => {
    const user = userEvent.setup();
    const mock = start();
    await screen.findByRole("heading", { level: 1, name: "Timeline" });
    mock.requestClose();
    const hint = await screen.findByRole("dialog", { name: "Gallery stays in the notification area" });
    const option = await within(hint).findByRole("checkbox", { name: "Also start Gallery with Windows" });
    expect(option).not.toBeChecked();
    await user.click(option);
    await user.click(within(hint).getByRole("button", { name: "OK" }));
    await expect.poll(() => mock.windowHidden).toBe(true);
    expect((await mock.startupState()).enabled).toBe(true);
  });

  it("starts with Windows from Settings, and only where Gallery can", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    const startWithWindows = await screen.findByRole("switch", { name: "Start with Windows" });
    expect(startWithWindows).toHaveAttribute("aria-checked", "false");
    await user.click(startWithWindows);
    await expect.poll(() => startWithWindows.getAttribute("aria-checked")).toBe("true");
    expect((await mock.startupState()).enabled).toBe(true);
  });

  it("offers no start with Windows to a portable Gallery", async () => {
    const user = userEvent.setup();
    const mock = start({ startup: { available: false } });
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await screen.findByRole("switch", { name: "Stay in the notification area" });
    expect(screen.queryByRole("switch", { name: "Start with Windows" })).not.toBeInTheDocument();
    mock.requestClose();
    const hint = await screen.findByRole("dialog", { name: "Gallery stays in the notification area" });
    expect(within(hint).queryByRole("checkbox")).not.toBeInTheDocument();
  });
});

describe("files", () => {
  it("lists the files folder by day, selects a day, opens a file and finds one by its name", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: /^Files/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Files" })).toBeInTheDocument();
    expect(await screen.findByText("11 files · Downloads › From phone")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "setup.exe waits for you" })).toBeInTheDocument();
    const days = screen.getAllByRole("button", { name: /^Select all \d+ files of / });
    await user.click(days[0]!);
    expect(screen.getByText("5 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to the Recycle Bin" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear the selection" }));

    await user.dblClick(screen.getByRole("button", { name: /^Boarding pass/ }));
    expect(mock.filesOpened).toContain("Boarding pass.pdf");
    await user.type(screen.getByRole("searchbox", { name: "Search the files" }), "zebra");
    expect(screen.getByRole("heading", { name: "No file is called “zebra”" })).toBeInTheDocument();
  });

  it("moves files to the Recycle Bin after asking", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: /^Files/ }));
    await user.click(await screen.findByRole("button", { name: /^Contacts/ }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Move to the Recycle Bin" }));
    const dialog = screen.getByRole("dialog", { name: "Move this file to the Recycle Bin?" });
    await user.click(within(dialog).getByRole("button", { name: "Move to the Recycle Bin" }));
    expect(await screen.findByText("Moved 1 file to the Recycle Bin")).toBeInTheDocument();
    expect((await mock.files()).files.some((file) => file.name === "Contacts.vcf")).toBe(false);
  });
});

describe("search", () => {
  it("finds albums, photos and files in the window, and all of them on a page", async () => {
    const user = userEvent.setup();
    start();
    await screen.findByRole("heading", { level: 1, name: "Timeline" });
    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "Search" });
    expect(await within(palette).findByText("Go to")).toBeInTheDocument();
    await user.type(within(palette).getByRole("combobox"), "alps");
    expect(await within(palette).findByText("Albums")).toBeInTheDocument();
    expect(await within(palette).findByRole("button", { name: /Alps hut tour\.gpx/ })).toBeInTheDocument();
    expect(within(palette).getByRole("radio", { name: /^Files/ })).toBeInTheDocument();

    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: /“alps”/ })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: /^Files · 1/ })).toBeInTheDocument();
    expect((await screen.findAllByRole("button", { name: /^Select all \d+ items of / })).length).toBeGreaterThan(0);
    expect((await backend!.settings()).recentSearches).toEqual(["alps"]);
  });

  it("adds a filter read from the words with Tab", async () => {
    const user = userEvent.setup();
    start();
    await user.click(await screen.findByRole("button", { name: /^Search/ }));
    const palette = await screen.findByRole("dialog", { name: "Search" });
    await user.type(within(palette).getByRole("combobox"), "pdf");
    expect(await within(palette).findByText("Only PDF files")).toBeInTheDocument();
    await user.keyboard("{Tab}");
    expect(within(palette).getByRole("button", { name: "Remove the filter PDF" })).toBeInTheDocument();
    expect(within(palette).getByRole("combobox")).toHaveValue("");
    expect(await within(palette).findByText("Files", { selector: "h3" })).toBeInTheDocument();
    await user.keyboard("{Backspace}");
    expect(within(palette).queryByRole("button", { name: "Remove the filter PDF" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the first start", () => {
  it("offers Windows' folders, counted, in Windows' language", async () => {
    start({ firstRun: true, language: "it" });
    expect(await screen.findByRole("heading", { name: "Benvenuto in Gallery" })).toBeInTheDocument();
    expect(screen.getByText("Immagini")).toBeInTheDocument();
    expect(await screen.findByText("1011 file")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inizia" })).toBeEnabled();
  });
});
