// The home page: every item of the library, by day.

import { FolderPlus, LoaderCircle } from "lucide-react";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useIndexStatus, useLibrary, useToast, type FolderSelect } from "../state/app";
import { TimelineView } from "../timeline/TimelineView";

function EmptyLibrary() {
  const backend = useBackend();
  const { t } = useI18n();
  const { reloadFolders, itemsChanged } = useLibrary();
  const toast = useToast();
  const add = () => {
    backend
      .pickFolder()
      .then((path) => (path ? backend.addLibraryFolders([path]) : null))
      .then(
        (folders) => {
          if (folders) {
            reloadFolders();
            itemsChanged();
          }
        },
        (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }),
      );
  };
  return (
    <div className="empty">
      <span className="empty-icon">
        <FolderPlus size={26} strokeWidth={1.75} aria-hidden />
      </span>
      <h2>{t.emptyLibraryTitle}</h2>
      <p>{t.emptyLibraryText}</p>
      <button type="button" className="btn btn-primary" onClick={add}>
        {t.addFolder}
      </button>
    </div>
  );
}

export function TimelinePage({ select }: { select?: FolderSelect | undefined }) {
  const { t } = useI18n();
  const { folders } = useLibrary();
  const { status } = useIndexStatus();
  const indexing = status.state !== "idle" && folders.length > 0;
  return (
    <TimelineView
      key={JSON.stringify(select ?? null)}
      album={null}
      viewKey="timeline"
      initialSelection={select ?? null}
      backLabel={t.backToTimeline}
      title={(counted) => (
        <>
          <h1>{t.timeline}</h1>
          {counted && <span className="page-count">{t.itemsAndFiles(counted.items, counted.files)}</span>}
        </>
      )}
      empty={
        indexing ? (
          <div className="empty">
            <span className="empty-icon">
              <LoaderCircle size={26} strokeWidth={1.75} className="spin" aria-hidden />
            </span>
            <h2>{t.indexing}</h2>
            <p>{t.emptyIndexingText}</p>
          </div>
        ) : (
          <EmptyLibrary />
        )
      }
    />
  );
}
