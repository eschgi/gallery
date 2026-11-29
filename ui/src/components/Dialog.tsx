// The app's own dialogs: a question before something that cannot be taken back lightly, and a name to type.

import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/i18n";

export function Dialog({
  title,
  children,
  onCancel,
  initialFocus,
  wide,
}: {
  title: string;
  children: ReactNode;
  onCancel(): void;
  initialFocus?: "input" | "confirm";
  /** For a dialog that explains, wider than one that asks. */
  wide?: boolean;
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const cancel = useEffectEvent(() => onCancel());

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const target =
      initialFocus === "input"
        ? box.current?.querySelector<HTMLElement>("input")
        : box.current?.querySelector<HTMLElement>("[data-confirm]");
    target?.focus();
    if (target instanceof HTMLInputElement) {
      target.select();
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      previous?.focus?.();
    };
  }, [initialFocus]);

  return (
    <div
      className="dialog-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className={wide ? "dialog dialog-wide" : "dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={box}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  detail,
  confirmLabel,
  cancelLabel,
  danger,
  onConfirm,
  onCancel,
  onDismiss,
  children,
}: {
  title: string;
  detail?: string;
  confirmLabel: string;
  /** The other button's words; Cancel when not given. */
  cancelLabel?: string;
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
  /** Esc and a click beside the dialog, when they do other than the other button. */
  onDismiss?(): void;
  /** What the dialog offers besides its two answers, below the detail. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={title} onCancel={onDismiss ?? onCancel} initialFocus="confirm">
      {detail && <p>{detail}</p>}
      {children}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {cancelLabel ?? t.cancel}
        </button>
        <button type="button" className={danger ? "btn btn-danger" : "btn btn-primary"} data-confirm onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

export function NameDialog({
  title,
  initial,
  confirmLabel,
  onSubmit,
  onCancel,
}: {
  title: string;
  initial: string;
  confirmLabel: string;
  onSubmit(name: string): void;
  onCancel(): void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) {
      onSubmit(trimmed);
    }
  };
  return (
    <Dialog title={title} onCancel={onCancel} initialFocus="input">
      <form onSubmit={submit}>
        <label className="field">
          <span className="visually-hidden">{t.albumName}</span>
          <input type="text" value={name} placeholder={t.albumName} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t.cancel}
          </button>
          <button type="submit" className="btn btn-primary" disabled={name.trim().length === 0}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
