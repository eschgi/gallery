// The page From phone (docs/ui.md): how a phone connects, in three steps (one network, the QR code, the files), what
// arrives, and the switch that turns receiving on. The QR code holds the PC's address on the network it shares with
// the phone, so that nothing needs typing.

import {
  Cable,
  Check,
  ChevronDown,
  CircleAlert,
  Folder,
  ImageOff,
  Info,
  Lock,
  ShieldCheck,
  Smartphone,
  Video,
  Wifi,
} from "lucide-react";
import { useState } from "react";
import type { ReceiveAddress, ReceivedFile, ReceiveStatus, SendingPhone } from "../api/types";
import { Popover } from "../components/Popover";
import { QrCode } from "../components/QrCode";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useNavigation, useToast } from "../state/app";
import { useReceive } from "../state/receive";
import "./receive.css";

function Network({
  addresses,
  address,
  onChoose,
}: {
  addresses: readonly ReceiveAddress[];
  address: ReceiveAddress | null;
  onChoose(address: string): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!address) {
    return (
      <p className="receive-network receive-network-none">
        <CircleAlert size={17} strokeWidth={2} aria-hidden />
        <span>{t.noNetwork}</span>
      </p>
    );
  }
  const Icon = address.kind === "ethernet" ? Cable : Wifi;
  const kind = address.public ? `${t.networkKinds[address.kind]} · ${t.publicNetwork}` : t.networkKinds[address.kind];
  return (
    <>
      <div className="receive-network">
        <Icon size={17} strokeWidth={2} aria-hidden className="receive-network-icon" />
        <div className="receive-network-text">
          <span className="receive-network-name">{address.network ?? address.interface}</span>
          <span className="receive-network-kind">{kind}</span>
        </div>
        <span className="receive-mono selectable">{address.address}</span>
        {addresses.length > 1 && (
          <Popover
            open={open}
            onClose={() => setOpen(false)}
            label={t.networkForPhone}
            trigger={
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
              >
                {t.otherNetwork}
                <ChevronDown size={15} strokeWidth={2} aria-hidden />
              </button>
            }
          >
            <div role="radiogroup" aria-label={t.networkForPhone}>
              <p className="menu-title">{t.networkForPhone}</p>
              {addresses.map((other) => (
                <button
                  key={other.address}
                  type="button"
                  role="radio"
                  aria-checked={other.address === address.address}
                  className="menu-item"
                  onClick={() => {
                    onChoose(other.address);
                    setOpen(false);
                  }}
                >
                  <span className="menu-check" aria-hidden>
                    {other.address === address.address && <Check size={15} strokeWidth={2.5} />}
                  </span>
                  <span className="menu-label">
                    {other.network ?? other.interface}
                    <span className="menu-detail">{other.address}</span>
                  </span>
                </button>
              ))}
            </div>
          </Popover>
        )}
      </div>
      {address.kind === "wifi" && <p className="receive-hint">{t.guestNetworkHint}</p>}
    </>
  );
}

function Sending({ phone }: { phone: SendingPhone }) {
  const { t, f } = useI18n();
  const fraction = phone.bytesTotal > 0 ? Math.min(1, phone.bytesDone / phone.bytesTotal) : 0;
  const name = t.devices[phone.device];
  return (
    <div className="receive-sending">
      <div className="receive-sending-head">
        <Smartphone size={18} strokeWidth={2} aria-hidden />
        <span className="receive-sending-device">{name}</span>
        <span className="receive-sending-count">
          {t.sendingOf(phone.filesDone, phone.filesTotal)} · {t.bytesOf(f.bytes(phone.bytesDone), f.bytes(phone.bytesTotal))}
        </span>
        <span className="receive-sending-left">{phone.secondsLeft !== null ? t.timeLeft(phone.secondsLeft) : ""}</span>
      </div>
      <div
        className="receive-progress"
        role="progressbar"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
      >
        <span style={{ width: `${fraction * 100}%` }} />
      </div>
      <ul className="receive-rows">
        {phone.files.map((file) => {
          const share = file.sizeBytes > 0 ? file.receivedBytes / file.sizeBytes : 0;
          return (
            <li key={file.id} className="receive-row" data-state="sending">
              <span className="receive-thumb receive-thumb-empty" aria-hidden>
                {/\.(mov|mp4|m4v|3gp|webm|mkv|avi)$/i.test(file.name) ? (
                  <Video size={18} strokeWidth={2} />
                ) : (
                  <Smartphone size={18} strokeWidth={2} />
                )}
              </span>
              <div className="receive-row-text">
                <span className="receive-row-name">{file.name}</span>
                <span className="receive-row-meta">{f.bytes(file.sizeBytes)}</span>
                <span className="receive-progress receive-progress-thin" aria-hidden>
                  <span style={{ width: `${share * 100}%` }} />
                </span>
              </div>
              <span className="receive-row-state">{f.percent(share)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ReceivedRow({ file }: { file: ReceivedFile }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const [failed, setFailed] = useState(false);
  const thumbnail = file.itemId !== null && !failed ? backend.thumbnailUrl(file.itemId, file.stamp ?? 0, "grid") : null;
  return (
    <li className="receive-row" data-state={file.duplicate ? "duplicate" : "received"}>
      {thumbnail ? (
        <img className="receive-thumb" src={thumbnail} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="receive-thumb receive-thumb-empty" aria-hidden>
          {file.kind === "video" ? <Video size={18} strokeWidth={2} /> : <ImageOff size={18} strokeWidth={2} />}
        </span>
      )}
      <div className="receive-row-text">
        <span className="receive-row-name">{file.name}</span>
        <span className="receive-row-meta">
          {f.bytes(file.sizeBytes)} · {f.instantTime(file.receivedAt)}
        </span>
      </div>
      <span className="receive-row-state">
        {!file.duplicate && <Check size={15} strokeWidth={2.5} aria-hidden />}
        {file.duplicate ? t.alreadyThere : t.receivedFile}
      </span>
    </li>
  );
}

function Failure({ status, onChangeFolder }: { status: ReceiveStatus; onChangeFolder(): void }) {
  const { t } = useI18n();
  if (status.state !== "failed" || status.failure === null) {
    return null;
  }
  const text =
    status.failure === "portInUse"
      ? t.receiveFailures.portInUse(status.port)
      : status.failure === "folder"
        ? t.receiveFailures.folder
        : t.receiveFailures.other;
  return (
    <div className="receive-failure" role="alert">
      <CircleAlert size={18} strokeWidth={2} aria-hidden />
      <span>{text}</span>
      {status.failure === "folder" && (
        <button type="button" className="btn btn-outline btn-sm" onClick={onChangeFolder}>
          {t.changeFolder}
        </button>
      )}
    </div>
  );
}

export function ReceivePage() {
  const backend = useBackend();
  const { t } = useI18n();
  const { status, set } = useReceive();
  const { navigate } = useNavigation();
  const toast = useToast();
  const [chosen, setChosen] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const fail = (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" });

  const on = status?.state === "on";
  const toggle = (value: boolean) => {
    setSwitching(true);
    backend
      .setReceiving(value)
      .then(set, fail)
      .finally(() => setSwitching(false));
  };
  const changeFolder = () => {
    backend.pickReceiveFolder().then((changed) => {
      if (changed) {
        set(changed);
      }
    }, fail);
  };

  const addresses = status?.addresses ?? [];
  const address = addresses.find((candidate) => candidate.address === chosen) ?? addresses[0] ?? null;
  const stateText = status ? t.receivingState[status.state] : "";

  return (
    <section className="receive-page">
      <header className="page-header">
        <div className="page-title">
          <h1>{t.fromPhone}</h1>
          {status && (
            <span className="receive-chip" data-state={status.state}>
              <span className="receive-dot" aria-hidden />
              {stateText}
            </span>
          )}
        </div>
        <label className="receive-toggle">
          {t.receive}
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={on}
            aria-label={t.receiveSwitch}
            disabled={!status || switching}
            onClick={() => toggle(!on)}
          />
        </label>
      </header>
      <div className="receive-scroll">
        {status && <Failure status={status} onChangeFolder={changeFolder} />}
        <div className="receive-grid">
          <section className="receive-column receive-connect" aria-labelledby="receive-connect">
            <h2 id="receive-connect">{t.connectPhone}</h2>
            <p className="receive-subtitle">{t.connectPhoneNote}</p>
            <div className="receive-card">
              <div className="receive-step">
                <span className="receive-step-number" aria-hidden>
                  1
                </span>
                <div className="receive-step-body">
                  <h3>{t.stepNetwork}</h3>
                  <p>{t.stepNetworkDetail}</p>
                  <Network addresses={addresses} address={address} onChoose={setChosen} />
                </div>
              </div>
              <div className="receive-step">
                <span className="receive-step-number" aria-hidden>
                  2
                </span>
                <div className="receive-step-body receive-step-scan">
                  <div className="receive-step-text">
                    <h3>{t.stepScan}</h3>
                    <p>{t.stepScanDetail}</p>
                    {address && (
                      <div className="receive-fallback">
                        <span>{t.noCamera}</span>
                        <span className="receive-mono receive-address selectable">
                          {address.url.replace(/^http:\/\//, "")}
                        </span>
                      </div>
                    )}
                    {status?.password && (
                      <p className="receive-password-note">
                        <Lock size={15} strokeWidth={2} aria-hidden />
                        <span>{t.passwordOnce}</span>
                      </p>
                    )}
                  </div>
                  {address && (
                    <div className="receive-qr" data-on={on}>
                      <QrCode text={address.url} label={t.qrCodeLabel} />
                      {!on && (
                        <div className="receive-qr-off">
                          <span>{t.receivingIsOff}</span>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={!status || switching}
                            onClick={() => toggle(true)}
                          >
                            {t.turnItOn}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="receive-step">
                <span className="receive-step-number" aria-hidden>
                  3
                </span>
                <div className="receive-step-body">
                  <h3>{t.stepChoose}</h3>
                  <p>{t.stepChooseDetail}</p>
                </div>
              </div>
            </div>
            <div className="receive-notes">
              <p>
                <ShieldCheck size={16} strokeWidth={2} aria-hidden />
                <span>{status?.password ? t.safetyNotePassword : t.safetyNote}</span>
              </p>
              <p>
                <Info size={16} strokeWidth={2} aria-hidden />
                <span>{t.firewallNote}</span>
              </p>
            </div>
          </section>

          <section className="receive-column receive-received" aria-labelledby="receive-received">
            <h2 id="receive-received">{t.received}</h2>
            <p className="receive-subtitle">{t.receivedNote}</p>
            <div className="receive-card">
              <div className="receive-folder">
                <span className="folder-tile">
                  <Folder size={18} strokeWidth={2} aria-hidden />
                </span>
                <div className="receive-folder-text">
                  <span className="receive-folder-path selectable">{status?.folder ?? ""}</span>
                  <span className="receive-folder-detail">{t.receivedThisWeek(status?.receivedThisWeek ?? 0)}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void backend.openReceiveFolder().catch(fail)}
                >
                  {t.openTheFolder}
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={changeFolder}>
                  {t.changeFolder}
                </button>
              </div>
              {status?.sending.map((phone) => (
                <Sending key={phone.id} phone={phone} />
              ))}
              {status && status.received.length > 0 ? (
                <ul className="receive-rows">
                  {status.received.map((file) => (
                    <ReceivedRow key={file.id} file={file} />
                  ))}
                </ul>
              ) : (
                <p className="receive-empty">{t.nothingReceived}</p>
              )}
              {status && status.received.some((file) => file.itemId !== null) && (
                <div className="receive-footer">
                  <button type="button" className="btn btn-link" onClick={() => navigate({ page: "timeline" })}>
                    {t.showInTimeline}
                  </button>
                </div>
              )}
            </div>
            <p className="receive-tray-note">
              <Info size={16} strokeWidth={2} aria-hidden />
              <span>{t.trayNote}</span>
            </p>
          </section>
        </div>
      </div>
    </section>
  );
}
