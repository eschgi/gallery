// A pop-up the app draws itself, under the control that opened it: closes on a click elsewhere and on Esc.

import { useEffect, useRef, type ReactNode } from "react";

export function Popover({
  open,
  onClose,
  trigger,
  children,
  align = "end",
  className,
  label,
}: {
  open: boolean;
  onClose(): void;
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  className?: string;
  label?: string;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const pointer = (event: PointerEvent) => {
      if (anchor.current && !anchor.current.contains(event.target as Node)) {
        closeRef.current();
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  return (
    <div className="anchor" ref={anchor}>
      {trigger}
      {open && (
        <div className={className ? `popover ${className}` : "popover"} data-align={align} role="dialog" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}
