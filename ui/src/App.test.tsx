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

describe("the first start", () => {
  it("offers Windows' folders, counted, in Windows' language", async () => {
    start({ firstRun: true, language: "it" });
    expect(await screen.findByRole("heading", { name: "Benvenuto in Gallery" })).toBeInTheDocument();
    expect(screen.getByText("Immagini")).toBeInTheDocument();
    expect(await screen.findByText("1011 file")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inizia" })).toBeEnabled();
  });
});
