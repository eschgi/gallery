import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockBackend, type MockBackend } from "../api/mock";
import { App } from "../App";

let backend: MockBackend | null = null;

function start() {
  backend = createMockBackend({ tick: false });
  render(<App backend={backend} />);
  return backend;
}

afterEach(() => {
  backend?.dispose();
  backend = null;
  vi.useRealTimers();
});

/** The viewer, found by its own Full screen button (a photo's: a video has another in its controls). */
async function viewer(): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: "Full screen" });
  return button.closest<HTMLElement>(".viewer")!;
}

describe("the slideshow", () => {
  it("plays the timeline in full screen, steps with the arrows, pauses with Space and ends with Esc", async () => {
    const user = userEvent.setup();
    const mock = start();
    await user.click(await screen.findByRole("button", { name: "Slideshow" }));

    const show = await screen.findByRole("dialog", { name: "Slideshow" });
    expect(within(show).getByText(/^1 of /)).toBeInTheDocument();
    expect(mock.fullscreen).toBe(true);

    await user.keyboard("{ArrowRight}");
    expect(within(show).getByText(/^2 of /)).toBeInTheDocument();
    // Back from the first to the last.
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(within(show).getByText(/^([\d,.'’ ]+) of \1$/)).toBeInTheDocument();

    await user.keyboard(" ");
    expect(within(show).getByRole("button", { name: "Play" })).toBeInTheDocument();
    await user.keyboard(" ");
    expect(within(show).getByRole("button", { name: "Pause" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Slideshow" })).not.toBeInTheDocument();
    expect(mock.fullscreen).toBe(false);
  });

  it("shows a photo for the seconds chosen once it is there, and keeps the choice", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const mock = start();
    const checks = await screen.findAllByRole("button", { name: /^Select the photo of / });
    await user.click(checks[0]!);
    await user.click(checks[1]!);
    await user.click(screen.getByRole("button", { name: "Slideshow" }));

    const show = await screen.findByRole("dialog", { name: "Slideshow" });
    expect(within(show).getByText("1 of 2")).toBeInTheDocument();
    const ten = within(show).getByRole("button", { name: /^10\s?s/ });
    await user.click(ten);
    expect(ten).toHaveAttribute("aria-pressed", "true");
    expect((await mock.settings()).slideshowSeconds).toBe(10);

    // The seconds count from when the photo is there.
    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(within(show).getByText("1 of 2")).toBeInTheDocument();
    fireEvent.load(await within(show).findByRole("img"));
    act(() => {
      vi.advanceTimersByTime(9_000);
    });
    expect(within(show).getByText("1 of 2")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1_500);
    });
    expect(within(show).getByText("2 of 2")).toBeInTheDocument();
  });

  it("names an item that cannot be shown at all a moment, and goes on", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    start();
    const checks = await screen.findAllByRole("button", { name: /^Select the photo of / });
    await user.click(checks[0]!);
    await user.click(checks[1]!);
    await user.click(screen.getByRole("button", { name: "Slideshow" }));

    const show = await screen.findByRole("dialog", { name: "Slideshow" });
    const original = await within(show).findByRole("img");
    const name = original.getAttribute("alt")!;
    // The original fails, the preview stands in and fails too (the mock serves both from one address, which fails
    // once): the item's name shows, never a broken image.
    fireEvent.error(original);
    const preview = within(show).queryByRole("img");
    if (preview) {
      fireEvent.error(preview);
    }
    expect(within(show).queryByRole("img")).not.toBeInTheDocument();
    expect(within(show).getByText(name)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1_500);
    });
    expect(within(show).getByText("2 of 2")).toBeInTheDocument();
  });

  it("ends at the item on screen, not at the next one still on its way", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    start();
    const photos = await screen.findAllByRole("button", { name: /^Photo of / });
    await user.dblClick(photos[0]!);
    const opened = await viewer();
    // The viewer is named after the item's file once its details are there.
    await waitFor(() => expect(opened.getAttribute("aria-label")).toMatch(/\.\w+$/));
    const name = opened.getAttribute("aria-label");
    await user.click(within(opened).getByRole("button", { name: "Slideshow" }));

    const show = await screen.findByRole("dialog", { name: "Slideshow" });
    fireEvent.load(await within(show).findByRole("img"));
    // The next item is on its way but not there yet when Esc comes.
    act(() => {
      vi.advanceTimersByTime(5_500);
    });
    await user.keyboard("{Escape}");
    const back = await viewer();
    await waitFor(() => expect(back.getAttribute("aria-label")).toBe(name));
  });

  it("takes the viewer's place from the item shown, and gives it back at the item shown last", async () => {
    const user = userEvent.setup();
    start();
    const photos = await screen.findAllByRole("button", { name: /^Photo of / });
    await user.dblClick(photos[2]!);
    const opened = await viewer();
    await user.click(within(opened).getByRole("button", { name: "Slideshow" }));

    const show = await screen.findByRole("dialog", { name: "Slideshow" });
    expect(document.querySelector(".viewer")).toBeNull();
    const position = within(show).getByText(/^\d+ of /).textContent;
    await user.keyboard("{ArrowRight}");
    expect(within(show).getByText(/^\d+ of /).textContent).not.toBe(position);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Slideshow" })).not.toBeInTheDocument();
    expect(await viewer()).toBeInTheDocument();
  });
});

describe("full screen", () => {
  it("comes and goes with F11 anywhere, and Esc leaves it before it closes the viewer", async () => {
    const user = userEvent.setup();
    const mock = start();
    await screen.findByRole("heading", { level: 1, name: "Timeline" });
    await user.keyboard("{F11}");
    expect(mock.fullscreen).toBe(true);
    await user.keyboard("{F11}");
    expect(mock.fullscreen).toBe(false);

    const photos = await screen.findAllByRole("button", { name: /^Photo of / });
    await user.dblClick(photos[0]!);
    const opened = await viewer();
    await user.click(within(opened).getByRole("button", { name: "Full screen" }));
    expect(mock.fullscreen).toBe(true);
    expect(opened).toHaveAttribute("data-fullscreen");
    expect(within(opened).getByRole("button", { name: "Exit full screen" })).toHaveAttribute("aria-pressed", "true");

    await user.keyboard("{Escape}");
    expect(mock.fullscreen).toBe(false);
    expect(opened).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(opened).not.toBeInTheDocument();
  });
});
