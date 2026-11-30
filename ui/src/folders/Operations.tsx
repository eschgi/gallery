// The operations on items, files and folders, wherever they are offered (the selection bar, the viewer, the page
// Folders): Copy to… and Move to… with the library's folders to choose from (or any other, through the system's
// picker), Rename…, Move to the Recycle Bin after a question, and New folder; a drop onto a folder copies or moves at
// once, and what was dropped from Explorer is copied in. Each tells what it did and has the library looked at again; a
// copy or a move runs as a transfer the card at the bottom follows and may stop (`transfers.tsx`). A page asks with
// `ask` and puts `dialogs` into what it shows.

import { ChevronRight, Folder } from "lucide-react";
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { FolderNode, Selection, Target } from "../api/types";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import { splitName } from "../files/kinds";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useLibrary, useToast } from "../state/app";
import { copyMessage, dropMessage, dropMoveMessage, moveMessage, recycleMessage } from "./messages";
import { useTransfers } from "./transfers";
import { countsOf, folderTree, isWithin, validName, whereText, type FolderTree } from "./tree";
import "./folders.css";

export type Question =
  | { kind: "copy" | "move"; selection: Selection; onDone?(): void }
  | { kind: "recycle"; selection: Selection; onDone?(): void }
  | { kind: "rename"; target: Target; name: string; onDone?(name: string): void }
  | { kind: "newFolder"; parent: FolderNode; onDone?(folder: FolderNode): void };

export interface Operations {
  ask(question: Question): void;
  /** Copies or moves at once into a folder of the library, as a drop onto it does. */
  transfer(kind: "copy" | "move", selection: Selection, destination: FolderNode, onDone?: () => void): void;
  /** Copies or moves what was dropped from Explorer into a folder of the library; `count` is how many Explorer gave. */
  dropped(destination: FolderNode, count: number, move: boolean): void;
  /** The dialog asking, if one is: the page shows it. */
  dialogs: ReactNode;
}

/** The drive of a path, as `D:`; empty for a share. */
const driveOf = (path: string) => path.slice(0, path.indexOf("\\")).toLowerCase();

export function useOperations(): Operations {
  const backend = useBackend();
  const { t } = useI18n();
  const library = useLibrary();
  const toast = useToast();
  const [question, setQuestion] = useState<Question | null>(null);
  const tree = useMemo(() => folderTree(library.tree), [library.tree]);
  const { itemsChanged, reloadAlbums, reloadFolders } = library;
  const fail = useCallback((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }), [toast, t]);
  const changed = useCallback(() => {
    itemsChanged();
    reloadAlbums();
    reloadFolders();
  }, [itemsChanged, reloadAlbums, reloadFolders]);

  const transfers = useTransfers();
  /** Where a folder of the library is, in words: `Archive › Weddings`. */
  const placeOf = (path: string | null) => {
    const node = path === null ? undefined : library.tree.find((each) => each.path.toLowerCase() === path.toLowerCase());
    return node ? whereText(tree, node.id) : (path ?? "…");
  };
  const transfer = (kind: "copy" | "move", selection: Selection, destination: string | null, onDone?: () => void) => {
    setQuestion(null);
    const asked = countsOf(selection);
    const only = asked.items + asked.files === 0 && asked.folders === 1 ? tree.byId.get(selection.folders![0]!) : undefined;
    // A folder moved to another drive is copied whole first, and only then leaves its place.
    const across = kind === "move" && only !== undefined && destination !== null && driveOf(only.path) !== driveOf(destination);
    const id = transfers.begin({
      kind,
      things: only?.name ?? t.transferWhat(asked.items, asked.files, asked.folders),
      where: placeOf(destination),
      folders: kind === "move" ? (selection.folders ?? []) : [],
      note: across && only ? t.transferAnotherDrive(only.name) : null,
    });
    const failed = (error: unknown) => {
      transfers.end(id);
      fail(error);
    };
    if (kind === "copy") {
      backend.copyTo(selection, destination, id).then((report) => {
        transfers.end(id);
        if (report) {
          toast.show({ message: copyMessage(t, report, asked), tone: report.failed > 0 ? "error" : "info" });
          if (report.copied > 0) {
            onDone?.();
            changed();
          }
        }
      }, failed);
    } else {
      backend.moveTo(selection, destination, id).then((report) => {
        transfers.end(id);
        if (report) {
          toast.show({ message: moveMessage(t, report, asked), tone: report.failed > 0 ? "error" : "info" });
          if (report.moved > 0) {
            onDone?.();
            changed();
          }
        }
      }, failed);
    }
  };
  const dropped = (destination: FolderNode, count: number, move: boolean) => {
    const id = transfers.begin({
      kind: move ? "move" : "copy",
      things: "",
      where: placeOf(destination.path),
      folders: [],
      note: null,
    });
    const told = (message: string, failed: number, done: number) => {
      transfers.end(id);
      toast.show({ message, tone: failed > 0 ? "error" : "info" });
      if (done > 0) {
        changed();
      }
    };
    const failed = (error: unknown) => {
      transfers.end(id);
      fail(error);
    };
    if (move) {
      backend
        .moveDropped(destination.id, id)
        .then((report) => told(dropMoveMessage(t, report, count), report.failed, report.moved), failed);
    } else {
      backend
        .copyDropped(destination.id, id)
        .then((report) => told(dropMessage(t, report, count), report.failed, report.copied), failed);
    }
  };

  let dialogs: ReactNode = null;
  if (question?.kind === "copy" || question?.kind === "move") {
    const { kind, selection, onDone } = question;
    dialogs = (
      <DestinationDialog
        kind={kind}
        selection={selection}
        tree={tree}
        onChoose={(path) => transfer(kind, selection, path, onDone)}
        onAnother={() => transfer(kind, selection, null, onDone)}
        onCancel={() => setQuestion(null)}
      />
    );
  } else if (question?.kind === "recycle") {
    const { selection, onDone } = question;
    const asked = countsOf(selection);
    const total = asked.items + asked.files + asked.folders;
    dialogs = (
      <ConfirmDialog
        title={t.recycleWhatQuestion(asked.items, asked.files, asked.folders)}
        detail={t.recycleWhatDetail(total, asked.folders > 0)}
        confirmLabel={t.moveToRecycleBin}
        danger
        onConfirm={() => {
          setQuestion(null);
          backend.moveToRecycleBin(selection).then((done) => {
            toast.show({ message: recycleMessage(t, done, asked) });
            onDone?.();
            changed();
          }, fail);
        }}
        onCancel={() => setQuestion(null)}
      />
    );
  } else if (question?.kind === "rename") {
    const { target, name, onDone } = question;
    dialogs = (
      <RenameDialog
        name={name}
        folder={target.kind === "folder"}
        onSubmit={(next) =>
          backend.rename(target, next).then((now) => {
            setQuestion(null);
            toast.show({ message: t.renamedTo(now) });
            onDone?.(now);
            changed();
          })
        }
        onCancel={() => setQuestion(null)}
      />
    );
  } else if (question?.kind === "newFolder") {
    const { parent, onDone } = question;
    dialogs = (
      <NewFolderDialog
        parent={parent}
        onSubmit={(name) =>
          backend.createFolder(parent.id, name).then((folder) => {
            setQuestion(null);
            toast.show({ message: t.folderMade(folder.name) });
            onDone?.(folder);
            reloadFolders();
          })
        }
        onCancel={() => setQuestion(null)}
      />
    );
  }

  return {
    ask: setQuestion,
    transfer: (kind, selection, destination, onDone) => transfer(kind, selection, destination.path, onDone),
    dropped,
    dialogs,
  };
}

/** The library's folders as a tree to choose one from; a folder moved can go neither into itself nor below it. */
function DestinationDialog({
  kind,
  selection,
  tree,
  onChoose,
  onAnother,
  onCancel,
}: {
  kind: "copy" | "move";
  selection: Selection;
  tree: FolderTree;
  onChoose(path: string): void;
  onAnother(): void;
  onCancel(): void;
}) {
  const { t } = useI18n();
  const asked = countsOf(selection);
  const title =
    kind === "copy"
      ? t.copyWhatTo(asked.items, asked.files, asked.folders)
      : t.moveWhatTo(asked.items, asked.files, asked.folders);
  const roots = tree.children.get(null) ?? [];
  const [chosen, setChosen] = useState<FolderNode | null>(null);
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set(roots.map((root) => root.id)));
  const moving = kind === "move" ? (selection.folders ?? []) : [];
  const refused = (id: number) => moving.some((folder) => isWithin(tree, id, folder));

  const rows: { node: FolderNode; depth: number }[] = [];
  const walk = (nodes: readonly FolderNode[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth });
      if (open.has(node.id)) {
        walk(tree.children.get(node.id) ?? [], depth + 1);
      }
    }
  };
  walk(roots, 0);

  return (
    <Dialog title={title} onCancel={onCancel} wide>
      <div className="destination-tree" role="radiogroup" aria-label={title}>
        {rows.map(({ node, depth }) => {
          const kids = tree.children.get(node.id) ?? [];
          const isOpen = open.has(node.id);
          return (
            <div
              key={node.id}
              className="destination-row"
              data-chosen={chosen?.id === node.id || undefined}
              style={{ paddingLeft: 4 + depth * 16 }}
            >
              {kids.length > 0 ? (
                <button
                  type="button"
                  className="destination-chevron"
                  aria-expanded={isOpen}
                  aria-label={isOpen ? t.collapseFolder(node.name) : t.expandFolder(node.name)}
                  title={isOpen ? t.collapseFolder(node.name) : t.expandFolder(node.name)}
                  onClick={() =>
                    setOpen((current) => {
                      const next = new Set(current);
                      if (isOpen) {
                        next.delete(node.id);
                      } else {
                        next.add(node.id);
                      }
                      return next;
                    })
                  }
                >
                  <ChevronRight size={14} strokeWidth={2} aria-hidden data-open={isOpen || undefined} />
                </button>
              ) : (
                <span className="destination-chevron" aria-hidden />
              )}
              <button
                type="button"
                role="radio"
                aria-checked={chosen?.id === node.id}
                className="destination-pick"
                disabled={refused(node.id)}
                title={node.path}
                onClick={() => setChosen(node)}
                onDoubleClick={() => onChoose(node.path)}
              >
                <Folder size={16} strokeWidth={2} aria-hidden />
                <span className="destination-name">{node.name}</span>
                {depth === 0 && <span className="destination-path">{node.path}</span>}
              </button>
            </div>
          );
        })}
      </div>
      <p className="dialog-note">{t.destinationNote}</p>
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost dialog-actions-start" onClick={onAnother}>
          {t.anotherFolder}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {t.cancel}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          data-confirm
          disabled={chosen === null}
          onClick={() => chosen && onChoose(chosen.path)}
        >
          {kind === "copy" ? t.copyHere : t.moveHere}
        </button>
      </div>
    </Dialog>
  );
}

/** A name to type, checked as Windows checks it; what the app answers (a name taken) shows below it. */
function NameForm({
  initial,
  ending,
  label,
  note,
  confirmLabel,
  onSubmit,
  onCancel,
}: {
  initial: string;
  /** A file's ending, which stays: shown beside the name. */
  ending: string;
  label: string;
  note: string | null;
  confirmLabel: string;
  onSubmit(name: string): Promise<unknown>;
  onCancel(): void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(initial);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const name = draft + ending;
  const valid = validName(name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || busy) {
      return;
    }
    setBusy(true);
    setFailure(null);
    onSubmit(name).catch((error: unknown) => {
      setFailure(errorText(t, error));
      setBusy(false);
    });
  };
  const said = failure ?? (draft !== "" && !valid ? t.invalidName : note);
  return (
    <form onSubmit={submit}>
      <div className="name-field">
        <label className="field">
          <span className="visually-hidden">{label}</span>
          <input
            type="text"
            value={draft}
            placeholder={label}
            aria-invalid={(draft !== "" && !valid) || failure !== null || undefined}
            onChange={(event) => {
              setDraft(event.target.value);
              setFailure(null);
            }}
          />
        </label>
        {ending && <span className="name-ending">{ending}</span>}
      </div>
      {said && (
        <p className="dialog-note" data-error={failure !== null || (draft !== "" && !valid) || undefined}>
          {said}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          {t.cancel}
        </button>
        <button type="submit" className="btn btn-primary" disabled={!valid || busy}>
          {confirmLabel}
        </button>
      </div>
    </form>
  );
}

/** A file keeps its ending: its name before it is what changes. */
function RenameDialog({
  name,
  folder,
  onSubmit,
  onCancel,
}: {
  name: string;
  folder: boolean;
  onSubmit(name: string): Promise<unknown>;
  onCancel(): void;
}) {
  const { t } = useI18n();
  const { stem, extension } = folder ? { stem: name, extension: "" } : splitName(name);
  return (
    <Dialog title={t.renameTitle} onCancel={onCancel} initialFocus="input">
      <NameForm
        initial={stem}
        ending={extension}
        label={t.newName}
        note={folder ? t.renameFolderNote : t.renameNote}
        confirmLabel={t.rename}
        onSubmit={(next) => (next === name ? Promise.resolve(onCancel()) : onSubmit(next))}
        onCancel={onCancel}
      />
    </Dialog>
  );
}

function NewFolderDialog({
  parent,
  onSubmit,
  onCancel,
}: {
  parent: FolderNode;
  onSubmit(name: string): Promise<unknown>;
  onCancel(): void;
}) {
  const { t } = useI18n();
  return (
    <Dialog title={t.newFolderIn(parent.name)} onCancel={onCancel} initialFocus="input">
      <NameForm
        initial={t.newFolder}
        ending=""
        label={t.folderName}
        note={null}
        confirmLabel={t.create}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    </Dialog>
  );
}
