// The app's own dialogs: a question before something that cannot be taken back lightly, and a name to type.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/i18n";

function Dialog({
  title,
  children,
  onCancel,
  initialFocus,
}: {
  title: string;
  children: ReactNode;
  onCancel(): void;
  initialFocus?: "input" | "confirm";
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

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
        cancelRef.current();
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
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={box}>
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
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  detail?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm(): void;
  onCancel(): void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={title} onCancel={onCancel} initialFocus="confirm">
      {detail && <p>{detail}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {t.cancel}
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
