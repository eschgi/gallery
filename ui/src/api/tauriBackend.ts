// The backend in Gallery's window: the app's commands over Tauri's IPC.

import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Backend } from "./backend";
import type { IndexStatus, LibraryChange, ReceiveStatus, VideoPreparation } from "./types";

function subscribe<T>(event: string, listener: (payload: T) => void): () => void {
  let stop: (() => void) | undefined;
  let stopped = false;
  void listen<T>(event, (message) => listener(message.payload)).then((unlisten) => {
    if (stopped) {
      unlisten();
    } else {
      stop = unlisten;
    }
  });
  return () => {
    stopped = true;
    stop?.();
  };
}

export const tauriBackend: Backend = {
  systemInfo: () => invoke("system_info"),

  settings: () => invoke("settings"),
  setSettings: (patch) => invoke("set_settings", { patch }),

  libraryFolders: () => invoke("library_folders"),
  pickFolder: () => invoke("pick_folder"),
  addLibraryFolders: (paths) => invoke("add_library_folders", { paths }),
  removeLibraryFolder: (id) => invoke("remove_library_folder", { id }),
  rescanLibraryFolder: (id) => invoke("rescan_library_folder", { id }),
  countFolder: (path) => invoke("count_folder", { path }),

  indexStatus: () => invoke("index_status"),
  pauseIndexing: (paused) => invoke("pause_indexing", { paused }),

  timeline: (query) => invoke("timeline", { query }),
  itemDetails: (id) => invoke("item_details", { id }),

  albums: () => invoke("albums"),
  createAlbum: (name, itemIds) => invoke("create_album", { name, itemIds }),
  addToAlbum: (albumId, itemIds) => invoke("add_to_album", { albumId, itemIds }),
  removeFromAlbum: (albumId, itemIds) => invoke("remove_from_album", { albumId, itemIds }),
  renameAlbum: (albumId, name) => invoke("rename_album", { albumId, name }),
  deleteAlbum: (albumId) => invoke("delete_album", { albumId }),
  hideFolderAlbum: (folderId, hidden) => invoke("hide_folder_album", { folderId, hidden }),

  copyTo: (itemIds) => invoke("copy_to", { itemIds }),
  moveTo: (itemIds) => invoke("move_to", { itemIds }),
  moveToRecycleBin: (itemIds) => invoke("move_to_recycle_bin", { itemIds }),
  revealInExplorer: (itemId) => invoke("reveal_in_explorer", { itemId }),
  openInDefaultApp: (itemId) => invoke("open_in_default_app", { itemId }),

  videoInfo: (id) => invoke("video_info", { id }),
  prepareVideo: (id) => invoke("prepare_video", { id }),
  cancelVideoPreparation: (id) => invoke("cancel_video_preparation", { id }),
  videoCache: () => invoke("video_cache"),
  clearVideoCache: () => invoke("clear_video_cache"),
  // The JPEG as the request's body, so that a frame of 4K is not sent as JSON.
  saveVideoFrame: (id, positionMs, jpeg) =>
    invoke("save_video_frame", jpeg, {
      headers: { "item-id": String(id), "position-ms": String(Math.max(0, Math.round(positionMs))) },
    }),
  openCodecPage: (codec) => invoke("open_codec_page", { codec }),

  thumbnailCache: () => invoke("thumbnail_cache"),
  clearThumbnails: () => invoke("clear_thumbnails"),
  openDataFolder: () => invoke("open_data_folder"),
  openLicenses: () => invoke("open_licenses"),

  showWindow: () => getCurrentWindow().show(),
  setWindowTheme: (theme) => getCurrentWindow().setTheme(theme),
  setFullscreen: (fullscreen) => getCurrentWindow().setFullscreen(fullscreen),

  thumbnailUrl: (id, stamp, size) => `${convertFileSrc(String(id), "thumb")}?size=${size}&v=${stamp}`,
  // The name after `file/`, encoded on its own: convertFileSrc would encode the slash too.
  fileThumbnailUrl: (name, stamp, size) =>
    `${convertFileSrc("file", "thumb")}/${encodeURIComponent(name)}?size=${size}&v=${stamp}`,
  originalUrl: (path) => convertFileSrc(path),

  receiveStatus: () => invoke("receive_status"),
  setReceiving: (on) => invoke("set_receiving", { on }),
  setReceivePassword: (password) => invoke("set_receive_password", { password }),
  pickReceiveFolder: () => invoke("pick_receive_folder"),
  openReceiveFolder: () => invoke("open_receive_folder"),
  pickReceiveFilesFolder: () => invoke("pick_receive_files_folder"),
  openFilesFolder: () => invoke("open_files_folder"),
  openReceived: (id) => invoke("open_received", { id }),
  keepReceived: (id) => invoke("keep_received", { id }),
  discardReceived: (id) => invoke("discard_received", { id }),

  files: () => invoke("files"),
  openFile: (name) => invoke("open_file", { name }),
  revealFile: (name) => invoke("reveal_file", { name }),
  copyFilesTo: (names) => invoke("copy_files_to", { names }),
  moveFilesTo: (names) => invoke("move_files_to", { names }),
  recycleFiles: (names) => invoke("recycle_files", { names }),

  search: (query) => invoke("search", { query }),
  searchOverview: () => invoke("search_overview"),
  hideWindow: () => invoke("hide_window"),
  quit: () => invoke("quit"),
  startupState: () => invoke("startup_state"),
  setStartWithWindows: (on) => invoke("set_start_with_windows", { on }),

  onIndexStatus: (listener) => subscribe<IndexStatus>("index-status", listener),
  onLibraryChanged: (listener) => subscribe<LibraryChange>("library-changed", listener),
  onReceiveStatus: (listener) => subscribe<ReceiveStatus>("receive-status", listener),
  onVideoProgress: (listener) => subscribe<VideoPreparation>("video-progress", listener),
  onCloseRequested: (listener) => subscribe<null>("close-requested", () => listener()),
};
