import { render, screen, within } from "@testing-library/react";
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
  it("shows how to connect, turns receiving on, and lists what arrives", async () => {
    const user = userEvent.setup();
    start();
    await user.click(await screen.findByRole("button", { name: "From phone" }));
    expect(await screen.findByRole("heading", { level: 1, name: "From phone" })).toBeInTheDocument();
    expect(await screen.findByText("Receiving is off")).toBeInTheDocument();
    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("192.168.1.23:27330")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Code that opens Gallery’s page on the phone" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Receive photos and videos from the phone" })).toHaveAttribute(
      "aria-checked",
      "false",
    );

    await user.click(screen.getByRole("button", { name: "Turn it on" }));
    expect(await screen.findByText("Receiving", { selector: ".receive-chip" })).toBeInTheDocument();
    expect(screen.queryByText("Receiving is off")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Receiving" })).toBeInTheDocument();
    expect(screen.getByText(/^sending 9 of 14/)).toBeInTheDocument();
    expect(screen.getByText("IMG_4826.HEIC")).toBeInTheDocument();
    expect(screen.getAllByText("Received", { selector: ".receive-row-state" }).length).toBeGreaterThan(0);
    expect(screen.getByText(/C:\\Users\\Anna\\Pictures\\From phone/)).toBeInTheDocument();

    await user.click(screen.getByRole("switch", { name: "Receive photos and videos from the phone" }));
    expect(await screen.findByText("Receiving is off")).toBeInTheDocument();
  });

  it("says the phone's hotspot is public, and in German", async () => {
    const user = userEvent.setup();
    start({ language: "de", receive: { on: true, network: "hotspot" } });
    await user.click(await screen.findByRole("button", { name: "Vom Handy" }));
    expect(await screen.findByText("Anna’s iPhone")).toBeInTheDocument();
    expect(screen.getByText("WLAN · Windows behandelt es als öffentlich")).toBeInTheDocument();
    expect(screen.getByText("Empfängt", { selector: ".receive-chip" })).toBeInTheDocument();
    expect(screen.getByText(/^sendet 9 von 14/)).toBeInTheDocument();
  });

  it("sets a password in Settings, which the page then mentions", async () => {
    const user = userEvent.setup();
    start();
    await user.click(await screen.findByRole("button", { name: "Settings" }));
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

    await user.click(screen.getByRole("button", { name: "From phone" }));
    expect(await screen.findByText("The phone asks for the password once.")).toBeInTheDocument();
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

describe("the first start", () => {
  it("offers Windows' folders, counted, in Windows' language", async () => {
    start({ firstRun: true, language: "it" });
    expect(await screen.findByRole("heading", { name: "Benvenuto in Gallery" })).toBeInTheDocument();
    expect(screen.getByText("Immagini")).toBeInTheDocument();
    expect(await screen.findByText("1011 file")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inizia" })).toBeEnabled();
  });
});
