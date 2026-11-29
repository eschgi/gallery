// A program, a script or a shortcut a phone sent, which Gallery holds in its data folder until the user keeps it (into
// the files folder, marked as from elsewhere, so that Windows asks before it runs) or deletes it (into the Recycle Bin).
// The pages From phone and Files show it.

import { ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { ReceivedFile } from "../api/types";
import { ConfirmDialog } from "../components/Dialog";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useToast } from "../state/app";
import { useReceive } from "../state/receive";

/** The last two names of a path, as the pages say where a file goes: Downloads › From phone. */
export function folderInWords(path: string): string {
  return path.split(/[\\/]/).filter((part) => part !== "").slice(-2).join(" › ");
}

export function HeldCard({ file, detail }: { file: ReceivedFile; detail?: string }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { status } = useReceive();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const fail = (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" });
  const keep = () => {
    setAsking(false);
    setBusy(true);
    backend
      .keepReceived(file.id)
      .then((name) => toast.show({ message: t.keptToast(name) }), fail)
      .finally(() => setBusy(false));
  };
  const discard = () => {
    setBusy(true);
    backend
      .discardReceived(file.id)
      .then(() => toast.show({ message: t.deletedToast(file.name) }), fail)
      .finally(() => setBusy(false));
  };
  return (
    <div className="held-card" role="group" aria-label={t.heldTitle(file.name)}>
      <ShieldAlert size={20} strokeWidth={2} aria-hidden className="held-icon" />
      <div className="held-text">
        <span className="held-title">{t.heldTitle(file.name)}</span>
        <span className="held-detail">{detail ?? t.heldDetail(f.bytes(file.sizeBytes))}</span>
      </div>
      <div className="held-actions">
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => setAsking(true)}>
          {t.keep}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={discard}>
          {t.deleteHeld}
        </button>
      </div>
      {asking && (
        <ConfirmDialog
          title={t.keepTitle(file.name)}
          detail={t.keepDetail(t.devicesInSentence[file.device])}
          confirmLabel={t.keepIt}
          onConfirm={keep}
          onCancel={() => setAsking(false)}
        >
          <p>{t.keepWhere(folderInWords(status?.filesFolder ?? ""))}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
