import { CircleCheck, CircleExclamationPoint, X } from "lucide-react";
import { useI18n } from "../i18n/i18n";
import { useToast } from "../state/app";

/** The confirmation of the last action, at the bottom of the window. */
export function ToastHost() {
  const { t } = useI18n();
  const { toast, dismiss } = useToast();
  if (!toast) {
    return null;
  }
  const Icon = toast.tone === "error" ? CircleExclamationPoint : CircleCheck;
  return (
    <div className="toast" role="status" data-tone={toast.tone ?? "info"}>
      <Icon size={18} strokeWidth={2} aria-hidden />
      <span className="toast-message">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className="btn btn-link"
          onClick={() => {
            toast.action?.run();
            dismiss();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="icon-btn icon-btn-sm" aria-label={t.dismiss} title={t.dismiss} onClick={dismiss}>
        <X size={16} strokeWidth={2} aria-hidden />
      </button>
    </div>
  );
}
