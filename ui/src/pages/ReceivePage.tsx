// The page From phone (docs/ui.md): the code a phone scans, what a phone sends now, and what arrived this week as
// deliveries, the files a phone chose at once. Photos and videos go to the timeline, any other file, programs too, to the
// files folder, which Folders shows. The QR code holds the PC's address on the network it shares with the phone, so that
// nothing needs typing; the help dialog says what to do when the phone still cannot connect.

import { Cable, CircleAlert, CircleHelp, Lock, ShieldCheck, Smartphone, Video, Wifi } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReceiveAddress, ReceivedFile, ReceiveStatus, SendingPhone } from "../api/types";
import { Dialog } from "../components/Dialog";
import { QrCode } from "../components/QrCode";
import { badgeOf, FileKindIcon, typeLabel } from "../files/kinds";
import { useI18n } from "../i18n/i18n";
import { countKinds, deliveries, folderInWords, type Delivery } from "../receive/deliveries";
import { errorText, useBackend, useLibrary, useNavigation, useSettings, useToast } from "../state/app";
import { useReceive } from "../state/receive";
import "./receive.css";

/** How many thumbnails a delivery shows before its +n. */
const THUMBNAILS = 8;

function NetworkLine({ address }: { address: ReceiveAddress }) {
  const { t } = useI18n();
  const Icon = address.kind === "ethernet" ? Cable : Wifi;
  const kind = address.public ? `${t.networkKinds[address.kind]} · ${t.publicNetwork}` : t.networkKinds[address.kind];
  return (
    <div className="receive-network">
      <Icon size={17} strokeWidth={2} aria-hidden className="receive-network-icon" />
      <span className="receive-network-name">{address.network ?? address.interface}</span>
      <span className="receive-network-kind">{kind}</span>
      <span className="receive-mono selectable">{address.url.replace(/^http:\/\//, "")}</span>
    </div>
  );
}

function HelpDialog({
  addresses,
  address,
  onChoose,
  onClose,
}: {
  addresses: readonly ReceiveAddress[];
  address: ReceiveAddress | null;
  onChoose(address: string): void;
  onClose(): void;
}) {
  const { t } = useI18n();
  const steps = [
    { title: t.helpNetworkTitle, text: t.helpNetwork },
    { title: t.helpFirewallTitle, text: t.helpFirewall },
    { title: t.helpAddressTitle, text: t.helpAddress },
  ];
  return (
    <Dialog title={t.helpTitle} onCancel={onClose} initialFocus="confirm" wide>
      <ol className="help-steps">
        {steps.map((step, index) => (
          <li key={step.title}>
            <span className="help-number" aria-hidden>
              {index + 1}
            </span>
            <div>
              <span className="help-title">{step.title}</span>
              <span className="help-text">{step.text}</span>
              {index === 2 && address && (
                <span className="receive-mono help-address selectable">{address.url.replace(/^http:\/\//, "")}</span>
              )}
            </div>
          </li>
        ))}
      </ol>
      {addresses.length > 1 && (
        <>
          <p className="help-networks-title">{t.codeIsFor}</p>
          <div role="radiogroup" aria-label={t.codeIsFor} className="help-networks">
            {addresses.map((other) => (
              <button
                key={other.address}
                type="button"
                role="radio"
                aria-checked={other.address === address?.address}
                className="help-network"
                onClick={() => onChoose(other.address)}
              >
                <span className="help-radio" aria-hidden />
                <span className="help-network-text">
                  <span className="help-network-name">{other.network ?? other.interface}</span>
                  <span className="help-network-kind">{t.networkKindDetails[other.kind]}</span>
                </span>
                <span className="receive-mono">{other.address}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-outline" data-confirm onClick={onClose}>
          {t.done}
        </button>
      </div>
    </Dialog>
  );
}

/** The code to scan, with the network it is for and what to do when the phone does not connect. */
function ConnectCard({
  status,
  address,
  onHelp,
  onHide,
}: {
  status: ReceiveStatus;
  address: ReceiveAddress | null;
  onHelp(): void;
  /** While a phone sends, the code folds back into its line. */
  onHide?(): void;
}) {
  const { t } = useI18n();
  return (
    <section className="receive-card connect-card" aria-label={t.scanCode}>
      {address ? (
        <div className="connect-qr">
          <QrCode text={address.url} label={t.qrCodeLabel} />
        </div>
      ) : (
        <div className="connect-qr connect-qr-none">
          <CircleAlert size={28} strokeWidth={1.75} aria-hidden />
        </div>
      )}
      <div className="connect-text">
        <h2>{t.scanCode}</h2>
        <p className="connect-detail">{t.scanCodeDetail}</p>
        {address ? (
          <>
            <NetworkLine address={address} />
            <p className="connect-hint">{address.kind === "wifi" ? t.sameNetwork : t.sameWiredNetwork}</p>
          </>
        ) : (
          <p className="connect-hint">{t.noNetwork}</p>
        )}
        {status.password && (
          <p className="connect-password">
            <Lock size={15} strokeWidth={2} aria-hidden />
            <span>{t.passwordOnce}</span>
          </p>
        )}
        <div className="connect-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={onHelp}>
            <CircleHelp size={15} strokeWidth={2} aria-hidden />
            {t.cantConnect}
          </button>
          {onHide && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onHide}>
              {t.hideCode}
            </button>
          )}
        </div>
        <p className="connect-safety">
          <ShieldCheck size={15} strokeWidth={2} aria-hidden />
          <span>{t.onlyThisNetwork}</span>
        </p>
      </div>
    </section>
  );
}

/** Receiving is on and a phone is connected: the code folds into one line. */
function ConnectLine({ address, onShowCode, onHelp }: { address: ReceiveAddress | null; onShowCode(): void; onHelp(): void }) {
  const { t } = useI18n();
  return (
    <div className="receive-card connect-line">
      <span className="receive-dot" data-state="on" aria-hidden />
      <span className="connect-line-state">{t.receivingOn}</span>
      {address && <NetworkLine address={address} />}
      <span className="connect-line-spacer" />
      <button type="button" className="btn btn-ghost btn-sm" onClick={onShowCode}>
        {t.showCode}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onHelp}>
        {t.cantConnect}
      </button>
    </div>
  );
}

function OffCard({ disabled, onTurnOn }: { disabled: boolean; onTurnOn(): void }) {
  const { t } = useI18n();
  return (
    <section className="receive-card off-card" aria-labelledby="receive-off-title">
      <span className="off-icon" aria-hidden>
        <Smartphone size={26} strokeWidth={1.75} />
      </span>
      <h2 id="receive-off-title">{t.offTitle}</h2>
      <p>{t.offDetail}</p>
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={onTurnOn}>
        {t.turnOnReceiving}
      </button>
      <p className="off-note">
        <ShieldCheck size={15} strokeWidth={2} aria-hidden />
        <span>{t.onlyThisNetwork}</span>
      </p>
    </section>
  );
}

function Thumbnail({ file, onClick, overlay }: { file: ReceivedFile | null; onClick?(): void; overlay?: string }) {
  const backend = useBackend();
  const [failed, setFailed] = useState(false);
  const url =
    file && file.itemId !== null && !failed ? backend.thumbnailUrl(file.itemId, file.stamp ?? 0, "grid") : null;
  const content = (
    <>
      {url ? (
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="thumb-empty" aria-hidden>
          {file?.kind === "video" ? <Video size={18} strokeWidth={2} /> : <Smartphone size={18} strokeWidth={2} />}
        </span>
      )}
      {file?.kind === "video" && url && (
        <span className="thumb-video" aria-hidden>
          <Video size={13} strokeWidth={2.25} />
        </span>
      )}
      {overlay && <span className="thumb-overlay">{overlay}</span>}
    </>
  );
  return onClick ? (
    <button type="button" className="delivery-thumb" title={file?.name} onClick={onClick}>
      {content}
    </button>
  ) : (
    <span className="delivery-thumb">{content}</span>
  );
}

/** Opens the timeline at an item: its place is where the timeline's view is kept while the user is elsewhere. */
function useShowInTimeline() {
  const { navigate, scrollMemory } = useNavigation();
  const { settings } = useSettings();
  return (itemId: number | null) => {
    if (itemId !== null) {
      scrollMemory.set(`timeline|${settings.sort}|${settings.order}|${settings.show}`, { key: itemId, offset: 120 });
    }
    navigate({ page: "timeline" });
  };
}

function FileRow({ file, state, onOpen }: { file: { name: string; kind: ReceivedFile["kind"]; sizeBytes: number }; state: string; onOpen?(): void }) {
  const { t, f } = useI18n();
  return (
    <li className="sending-row">
      <span className="file-badge" data-kind={file.kind} aria-hidden>
        {badgeOf(file.name) || <FileKindIcon name={file.name} kind={file.kind} size={16} />}
      </span>
      <span className="sending-row-text">
        <span className="sending-row-name">{file.name}</span>
        <span className="sending-row-facts">{t.fileFacts(typeLabel(t, file.name, file.kind), f.bytes(file.sizeBytes))}</span>
      </span>
      <span className="sending-row-state">{state}</span>
      {onOpen && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onOpen}>
          {t.open}
        </button>
      )}
    </li>
  );
}

function SendingCard({ phone, received, filesFolder }: { phone: SendingPhone; received: readonly ReceivedFile[]; filesFolder: string }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const toast = useToast();
  const fraction = phone.bytesTotal > 0 ? Math.min(1, phone.bytesDone / phone.bytesTotal) : 0;
  const name = t.devices[phone.device];
  const arrived = received.filter((file) => file.sender === phone.id && phone.batch !== null && file.batch === phone.batch);
  const arrivedItems = arrived.filter((file) => file.place === "library");
  const arrivedFiles = arrived.filter((file) => file.place !== "library");
  const sendingItems = phone.files.filter((file) => file.kind === "photo" || file.kind === "video");
  const sendingFiles = phone.files.filter((file) => file.kind !== "photo" && file.kind !== "video");
  const toCome = Math.max(0, phone.filesTotal - phone.filesDone - phone.files.length);
  const anyFile = arrivedFiles.length > 0 || sendingFiles.length > 0;
  const showInTimeline = useShowInTimeline();
  return (
    <section className="receive-card sending-card" aria-label={t.phoneSending(name, phone.filesTotal)}>
      <div className="sending-head">
        <Smartphone size={18} strokeWidth={2} aria-hidden />
        <span className="sending-title">{t.phoneSending(name, phone.filesTotal)}</span>
        {phone.secondsLeft !== null && <span className="sending-left">{t.timeLeft(phone.secondsLeft)}</span>}
        <span className="sending-count">
          {t.sendingProgress(phone.filesDone, phone.filesTotal, t.bytesOf(f.bytes(phone.bytesDone), f.bytes(phone.bytesTotal)))}
        </span>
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
      {(arrivedItems.length > 0 || sendingItems.length > 0) && (
        <div className="delivery-thumbs">
          {arrivedItems.slice(0, THUMBNAILS).map((file) => (
            <Thumbnail key={file.id} file={file} onClick={() => showInTimeline(file.itemId)} />
          ))}
          {sendingItems.map((file) => (
            <Thumbnail
              key={file.id}
              file={null}
              overlay={f.percent(file.sizeBytes > 0 ? file.receivedBytes / file.sizeBytes : 0)}
            />
          ))}
          {arrivedItems.length > THUMBNAILS && <span className="delivery-more">{t.more(arrivedItems.length - THUMBNAILS)}</span>}
        </div>
      )}
      {(arrivedFiles.length > 0 || sendingFiles.length > 0 || toCome > 0) && (
        <ul className="sending-rows">
          {arrivedFiles.map((file) => (
            <FileRow
              key={file.id}
              file={file}
              state={t.arrived}
              onOpen={
                file.place === "files"
                  ? () => void backend.openReceived(file.id).catch((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }))
                  : undefined
              }
            />
          ))}
          {sendingFiles.map((file) => (
            <FileRow key={file.id} file={file} state={f.percent(file.sizeBytes > 0 ? file.receivedBytes / file.sizeBytes : 0)} />
          ))}
          {toCome > 0 && <li className="sending-more">{t.moreToCome(toCome)}</li>}
        </ul>
      )}
      <p className="sending-note">{anyFile ? t.sendingNoteFiles(folderInWords(filesFolder)) : t.sendingNotePhotos}</p>
    </section>
  );
}

/** A path as Windows compares it: whatever its case, without a separator at its end. */
function pathKey(path: string): string {
  return path.replace(/[\\/]+$/, "").toLowerCase();
}

/** Opens the files folder on the page Folders, the files of a delivery selected by their names. */
function useShowFiles() {
  const { tree } = useLibrary();
  const { status } = useReceive();
  const { navigate } = useNavigation();
  return (names: readonly string[]) => {
    const wanted = pathKey(status?.filesFolder ?? "");
    const node = tree.find((each) => pathKey(each.path) === wanted);
    navigate({ page: "folders", folder: node?.id ?? null, select: { names } });
  };
}

function DeliveryCard({ delivery }: { delivery: Delivery }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const toast = useToast();
  const showFiles = useShowFiles();
  const showInTimeline = useShowInTimeline();
  const { photos, videos } = countKinds(delivery.items);
  const parts = [
    ...(photos > 0 ? [t.photoCount(photos)] : []),
    ...(videos > 0 ? [t.videoCount(videos)] : []),
    ...(delivery.files.length > 0 ? [t.fileCount(delivery.files.length)] : []),
  ];
  const newestItem = delivery.items.find((file) => file.itemId !== null)?.itemId ?? null;
  return (
    <article className="delivery">
      <header className="delivery-head">
        <Smartphone size={17} strokeWidth={2} aria-hidden />
        <span className="delivery-device">{t.devices[delivery.device]}</span>
        <span className="delivery-when">{f.when(delivery.at)}</span>
        <span className="delivery-summary">· {f.list(parts)}</span>
        <span className="delivery-spacer" />
        {delivery.items.length > 0 && (
          <button type="button" className="btn btn-link" onClick={() => showInTimeline(newestItem)}>
            {t.showInTimeline}
          </button>
        )}
        {delivery.files.length > 0 && (
          <button
            type="button"
            className="btn btn-link"
            onClick={() => showFiles(delivery.files.map((file) => file.name))}
          >
            {t.showInFolders}
          </button>
        )}
      </header>
      {delivery.items.length > 0 && (
        <div className="delivery-thumbs">
          {delivery.items.slice(0, THUMBNAILS).map((file) => (
            <Thumbnail key={file.id} file={file} onClick={() => showInTimeline(file.itemId)} />
          ))}
          {delivery.items.length > THUMBNAILS && (
            <span className="delivery-more">{t.more(delivery.items.length - THUMBNAILS)}</span>
          )}
        </div>
      )}
      {delivery.files.length > 0 && (
        <ul className="delivery-files">
          {delivery.files.map((file) => (
            <li key={file.id}>
              <button
                type="button"
                className="delivery-file"
                title={file.name}
                onClick={() =>
                  void backend.openReceived(file.id).catch((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }))
                }
              >
                <FileKindIcon name={file.name} kind={file.kind} size={18} />
                <span className="delivery-file-name">{file.name}</span>
                <span className="delivery-file-size">{f.bytes(file.sizeBytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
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
  const toast = useToast();
  const [chosen, setChosen] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [help, setHelp] = useState(false);
  const fail = (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" });

  // As it is now: a file deleted or moved in Explorer while the folders are not watched leaves the list here.
  useEffect(() => {
    let current = true;
    backend.receiveStatus().then(
      (fresh) => {
        if (current) {
          set(fresh);
        }
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [backend, set]);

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
  const sending = on ? (status?.sending ?? []) : [];
  // What a phone sends now shows in its card, not yet among the arrivals.
  const onTheirWay = new Set(sending.map((phone) => `${phone.id}|${phone.batch}`));
  const arrivals = deliveries(status?.received ?? []).filter((delivery) => !onTheirWay.has(delivery.key));

  return (
    <section className="receive-page">
      <header className="page-header">
        <div className="page-title">
          <h1>{t.fromPhone}</h1>
          {status && (
            <span className="receive-chip" data-state={status.state}>
              <span className="receive-dot" data-state={status.state} aria-hidden />
              {t.receivingState[status.state]}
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
        <div className="receive-column">
          {status && <Failure status={status} onChangeFolder={changeFolder} />}
          {status && !on && <OffCard disabled={switching} onTurnOn={() => toggle(true)} />}
          {status && on && (sending.length > 0 && !showCode ? (
            <ConnectLine address={address} onShowCode={() => setShowCode(true)} onHelp={() => setHelp(true)} />
          ) : (
            <ConnectCard
              status={status}
              address={address}
              onHelp={() => setHelp(true)}
              onHide={sending.length > 0 ? () => setShowCode(false) : undefined}
            />
          ))}
          {status &&
            sending.map((phone) => (
              <SendingCard key={phone.id} phone={phone} received={status.received} filesFolder={status.filesFolder} />
            ))}
          <section className="arrivals" aria-labelledby="arrivals-title">
            <h2 id="arrivals-title">
              {t.arrivals} <span className="arrivals-when">· {t.thisWeek}</span>
            </h2>
            {arrivals.length > 0 ? (
              <>
                {arrivals.map((delivery) => (
                  <DeliveryCard key={delivery.key} delivery={delivery} />
                ))}
                <p className="arrivals-note">{t.arrivalsNote}</p>
              </>
            ) : (
              <p className="arrivals-empty">{t.nothingArrived}</p>
            )}
          </section>
        </div>
      </div>
      {help && (
        <HelpDialog addresses={addresses} address={address} onChoose={setChosen} onClose={() => setHelp(false)} />
      )}
    </section>
  );
}
