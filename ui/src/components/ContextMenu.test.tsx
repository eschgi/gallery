import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ContextMenu, type MenuEntry } from "./ContextMenu";

function Opener({ entries }: { entries: readonly MenuEntry[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Photo
      </button>
      {open && <ContextMenu at={{ x: 10, y: 10 }} label="Photo" entries={entries} onClose={() => setOpen(false)} />}
    </>
  );
}

describe("ContextMenu", () => {
  it("goes through its actions with the keys, runs one, and gives the focus back", async () => {
    const user = userEvent.setup();
    const renamed = vi.fn<() => void>();
    render(
      <Opener
        entries={[
          { label: "Open", icon: null, strong: true, keys: "Enter" },
          "divider",
          { label: "Rename…", icon: null, keys: "F2", run: renamed },
          { label: "Copy path", icon: null },
        ]}
      />,
    );
    const photo = screen.getByRole("button", { name: "Photo" });
    await user.click(photo);
    const menu = screen.getByRole("menu", { name: "Photo" });
    expect(within(menu).getByRole("menuitem", { name: /^Open/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(within(menu).getByRole("menuitem", { name: /^Rename/ })).toHaveFocus();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(within(menu).getByRole("menuitem", { name: "Copy path" })).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(renamed).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(photo).toHaveFocus();
  });

  it("closes on Esc and on a press elsewhere, and opens a submenu with the right arrow", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Opener
          entries={[
            { label: "Open", icon: null },
            { label: "Add to album", icon: null, submenu: () => <p>Albums</p> },
          ]}
        />
        <p>Elsewhere</p>
      </>,
    );
    await user.click(screen.getByRole("button", { name: "Photo" }));
    await user.keyboard("{ArrowDown}{ArrowRight}");
    expect(screen.getByText("Albums")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Add to album" })).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{ArrowLeft}");
    expect(screen.queryByText("Albums")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Photo" }));
    await user.click(screen.getByText("Elsewhere"));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
