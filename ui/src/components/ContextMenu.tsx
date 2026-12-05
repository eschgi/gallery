// Shoebox's own menu at a point: a right-click's, a press held's, a finger held's, the menu key's. Each action shows
// its key at its end, the one a double-click does in bold; a submenu opens beside it. It closes on a press elsewhere,
// Esc, a scroll and when the window loses the focus, and gives the focus back to what had it. Up and Down go through
// it, Right opens a submenu and Left closes it.

import { ChevronRight } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface MenuAction {
  label: string;
  icon: ReactNode;
  /** The key that does the same, at its end: F2, Ctrl+Shift+C, Del. */
  keys?: string;
  /** What a double-click does, in bold. */
  strong?: boolean;
  run?(): void;
  /** A submenu beside the menu rather than an action: what it shows, given a way to close the whole menu. */
  submenu?(close: () => void): ReactNode;
}

export type MenuEntry = MenuAction | "divider";

export interface MenuPoint {
  x: number;
  y: number;
}

/** How far from the window's edges the menu stays. */
const MARGIN = 8;

/** Where a menu opened from the keyboard shows: below the start of the element that has the focus. */
export function menuPointOf(element: Element): MenuPoint {
  const box = element.getBoundingClientRect();
  return { x: box.left + Math.min(24, box.width / 2), y: box.top + Math.min(box.height / 2, 32) };
}

function items(menu: HTMLElement): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]:not(:disabled)')];
}

export function ContextMenu({
  at,
  label,
  title = null,
  entries,
  onClose,
}: {
  at: MenuPoint;
  /** What the menu is for, for a screen reader: a file's name, `3 selected`. */
  label: string;
  /** A heading above the actions, for several at once. */
  title?: string | null;
  entries: readonly MenuEntry[];
  onClose(): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  // The submenu open: by its action, level with it.
  const [submenu, setSubmenu] = useState<{ index: number; top: number } | null>(null);
  const openSubmenu = (entry: HTMLElement, index: number) => setSubmenu({ index, top: entry.offsetTop - 6 });
  const close = useEffectEvent(() => onClose());

  // Beside the pointer, inside the window: to its left, or above it, where it would reach beyond the edge.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) {
      return;
    }
    const { width, height } = element.getBoundingClientRect();
    const left = at.x + 2 + width + MARGIN > window.innerWidth ? Math.max(MARGIN, at.x - 2 - width) : at.x + 2;
    const top = at.y + 2 + height + MARGIN > window.innerHeight ? Math.max(MARGIN, at.y - 2 - height) : at.y + 2;
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.dataset.side = left + width / 2 > window.innerWidth / 2 ? "left" : "right";
    element.dataset.placed = "";
  }, [at.x, at.y]);

  // A submenu taller than the room below its action moves up, to stay inside the window.
  useLayoutEffect(() => {
    const element = side.current;
    if (!element || !submenu) {
      return;
    }
    const over = element.getBoundingClientRect().bottom - (window.innerHeight - MARGIN);
    if (over > 0) {
      element.style.top = `${submenu.top - over}px`;
    }
  }, [submenu]);

  // The first action has the focus, and what had it before gets it back.
  useEffect(() => {
    const element = box.current;
    const before = document.activeElement;
    if (element) {
      items(element)[0]?.focus({ preventScroll: true });
    }
    return () => {
      const now = document.activeElement;
      if (before instanceof HTMLElement && (now === null || now === document.body || element?.contains(now))) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const element = box.current;
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !element?.contains(event.target)) {
        close();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    const away = () => close();
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", outside, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("blur", away);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", outside, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", away);
      window.removeEventListener("resize", away);
    };
  }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = event.currentTarget;
    // A submenu's own field and list take their keys.
    if (!(event.target instanceof HTMLElement) || event.target.closest(".context-submenu")) {
      return;
    }
    const all = items(menu);
    const now = all.indexOf(event.target);
    let next: number | null = null;
    if (event.key === "ArrowDown") {
      next = (now + 1) % all.length;
    } else if (event.key === "ArrowUp") {
      next = (now - 1 + all.length) % all.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = all.length - 1;
    } else if (event.key === "ArrowRight" && event.target.dataset.submenu !== undefined) {
      openSubmenu(event.target, Number(event.target.dataset.submenu));
    } else if (event.key === "ArrowLeft") {
      setSubmenu(null);
    } else {
      return;
    }
    event.preventDefault();
    if (next !== null) {
      setSubmenu(null);
      all[next]?.focus();
    }
  };

  return createPortal(
    <div
      ref={box}
      className="context-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={{ left: at.x, top: at.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {title && (
        <div className="menu-title" aria-hidden>
          {title}
        </div>
      )}
      {entries.map((entry, index) => {
        if (entry === "divider") {
          return <div key={index} className="menu-divider" aria-hidden />;
        }
        const opens = entry.submenu !== undefined;
        return (
          <button
            key={index}
            type="button"
            role="menuitem"
            className="menu-item context-item"
            data-strong={entry.strong || undefined}
            data-active={(opens && submenu?.index === index) || undefined}
            data-submenu={opens ? index : undefined}
            aria-haspopup={opens ? "menu" : undefined}
            aria-expanded={opens ? submenu?.index === index : undefined}
            onPointerEnter={(event) => (opens ? openSubmenu(event.currentTarget, index) : setSubmenu(null))}
            onClick={(event) => {
              if (opens) {
                if (submenu?.index === index) {
                  setSubmenu(null);
                } else {
                  openSubmenu(event.currentTarget, index);
                }
                return;
              }
              onClose();
              entry.run?.();
            }}
          >
            <span className="menu-icon">{entry.icon}</span>
            <span className="menu-label">{entry.label}</span>
            {entry.keys && <span className="menu-keys">{entry.keys}</span>}
            {opens && <ChevronRight size={15} strokeWidth={2} className="menu-more" aria-hidden />}
          </button>
        );
      })}
      {submenu !== null && typeof entries[submenu.index] === "object" && (
        <div ref={side} className="context-submenu" style={{ top: submenu.top }}>
          {(entries[submenu.index] as MenuAction).submenu?.(onClose)}
        </div>
      )}
    </div>,
    document.body,
  );
}
