// Everything the UI asks of the app: its commands, its events and the addresses of thumbnails and originals. The app
// (app/src/commands.rs) answers in the window; mock.ts answers in a browser, for development and the UI's tests.

import type {
  AlbumList,
  AlbumSummary,
  CacheInfo,
  CopyReport,
  FileList,
  FilesReport,
  FolderCount,
  IndexStatus,
  ItemDetails,
  LibraryChange,
  LibraryFolderInfo,
  MissingCodec,
  MoveReport,
  ReceiveStatus,
  SavedFrame,
  SearchOverview,
  SearchQuery,
  SearchResults,
  Settings,
  StartupState,
  SettingsPatch,
  SystemInfo,
  Timeline,
  TimelineQuery,
  VideoCacheInfo,
  VideoInfo,
  VideoPreparation,
} from "./types";

export type ThumbnailSize = "grid" | "preview";

export interface Backend {
  systemInfo(): Promise<SystemInfo>;

  settings(): Promise<Settings>;
  setSettings(patch: SettingsPatch): Promise<Settings>;

  libraryFolders(): Promise<LibraryFolderInfo[]>;
  /** Opens the system's folder picker; null when the user cancels. */
  pickFolder(): Promise<string | null>;
  addLibraryFolders(paths: string[]): Promise<LibraryFolderInfo[]>;
  removeLibraryFolder(id: number): Promise<void>;
  /** One library folder, or all of them with null. */
  rescanLibraryFolder(id: number | null): Promise<void>;
  countFolder(path: string): Promise<FolderCount>;

  indexStatus(): Promise<IndexStatus>;
  pauseIndexing(paused: boolean): Promise<IndexStatus>;

  timeline(query: TimelineQuery): Promise<Timeline>;
  itemDetails(id: number): Promise<ItemDetails>;

  albums(): Promise<AlbumList>;
  createAlbum(name: string, itemIds: number[]): Promise<AlbumSummary>;
  addToAlbum(albumId: number, itemIds: number[]): Promise<AlbumSummary>;
  removeFromAlbum(albumId: number, itemIds: number[]): Promise<void>;
  renameAlbum(albumId: number, name: string): Promise<AlbumSummary>;
  deleteAlbum(albumId: number): Promise<void>;
  hideFolderAlbum(folderId: number, hidden: boolean): Promise<void>;

  /** Asks for a folder and copies the items into it; null when the user cancels the picker. */
  copyTo(itemIds: number[]): Promise<CopyReport | null>;
  /** Asks for a folder and moves the items into it; null when the user cancels the picker. */
  moveTo(itemIds: number[]): Promise<MoveReport | null>;
  /** Returns how many were moved. */
  moveToRecycleBin(itemIds: number[]): Promise<number>;
  revealInExplorer(itemId: number): Promise<void>;
  openInDefaultApp(itemId: number): Promise<void>;

  /** A video's facts, its type with its codecs for the WebView's `canPlayType`, and whether Gallery can convert it. */
  videoInfo(id: number): Promise<VideoInfo>;
  /** The video converted for the window: ready at once where it was before, else on its way (onVideoProgress). */
  prepareVideo(id: number): Promise<VideoPreparation>;
  cancelVideoPreparation(id: number): Promise<void>;
  videoCache(): Promise<VideoCacheInfo>;
  clearVideoCache(): Promise<void>;
  /** Saves a frame (a JPEG) of the video as a photo beside it; the moment in milliseconds. */
  saveVideoFrame(id: number, positionMs: number, jpeg: Uint8Array): Promise<SavedFrame>;
  /** Opens the Microsoft Store at the extension Windows lacks, or Settings at its optional features. */
  openCodecPage(codec: MissingCodec): Promise<void>;

  thumbnailCache(): Promise<CacheInfo>;
  clearThumbnails(): Promise<void>;
  openDataFolder(): Promise<void>;
  openLicenses(): Promise<void>;

  /** The window starts hidden and is shown once the UI has drawn, so that no blank page flashes. */
  showWindow(): Promise<void>;
  /**
   * Gives the native title bar the theme's light or dark, or with null Windows' own, for *Same as Windows*: a forced
   * light or dark sets the WebView's `prefers-color-scheme` too, which would then no longer follow Windows.
   */
  setWindowTheme(theme: "light" | "dark" | null): Promise<void>;
  /** Fills the screen with the window, without its title bar and the taskbar, or gives it its size back. */
  setFullscreen(fullscreen: boolean): Promise<void>;

  thumbnailUrl(id: number, stamp: number, size: ThumbnailSize): string;
  /** A file of the files folder as the system draws it (a PDF's first page); it fails where the system draws none. */
  fileThumbnailUrl(name: string, stamp: number, size: ThumbnailSize): string;
  /** The original file, for what the WebView shows itself (ItemDetails.viewable). */
  originalUrl(path: string): string;

  /** Receiving from a phone, as the page From phone shows it. */
  receiveStatus(): Promise<ReceiveStatus>;
  /** Starts or stops receiving; a start that fails says why in the status. */
  setReceiving(on: boolean): Promise<ReceiveStatus>;
  /** A password phones give before they send, or none with null. */
  setReceivePassword(password: string | null): Promise<ReceiveStatus>;
  /** Asks for the upload folder; null when the user cancels the picker. */
  pickReceiveFolder(): Promise<ReceiveStatus | null>;
  openReceiveFolder(): Promise<void>;
  /** Asks for the files folder, for every file that is no photo or video; null when the user cancels the picker. */
  pickReceiveFilesFolder(): Promise<ReceiveStatus | null>;
  openFilesFolder(): Promise<void>;
  /** Opens a file a phone sent in its own program; not one held. */
  openReceived(id: string): Promise<void>;
  /** Keeps a program, a script or a shortcut a phone sent, into the files folder; returns its name there. */
  keepReceived(id: string): Promise<string>;
  /** Moves a held program, script or shortcut to the Recycle Bin. */
  discardReceived(id: string): Promise<void>;

  /** The files folder and its files, the newest first. */
  files(): Promise<FileList>;
  openFile(name: string): Promise<void>;
  revealFile(name: string): Promise<void>;
  /** Asks for a folder and copies the files into it; null when the user cancels the picker. */
  copyFilesTo(names: string[]): Promise<FilesReport | null>;
  /** Asks for a folder and moves the files into it; null when the user cancels the picker. */
  moveFilesTo(names: string[]): Promise<FilesReport | null>;
  recycleFiles(names: string[]): Promise<FilesReport>;

  /** Searches the albums, the items and the files; a search for nothing finds nothing. */
  search(query: SearchQuery): Promise<SearchResults>;
  /** What there is to search, for the search window's suggestions. */
  searchOverview(): Promise<SearchOverview>;
  /** Hides the window: Gallery goes on in the notification area. */
  hideWindow(): Promise<void>;
  quit(): Promise<void>;
  /** Whether Gallery starts with Windows, and whether it can. */
  startupState(): Promise<StartupState>;
  setStartWithWindows(on: boolean): Promise<StartupState>;

  /** Returns a function that stops listening. */
  onIndexStatus(listener: (status: IndexStatus) => void): () => void;
  onLibraryChanged(listener: (change: LibraryChange) => void): () => void;
  onReceiveStatus(listener: (status: ReceiveStatus) => void): () => void;
  /** A video being converted came further, is ready or failed. */
  onVideoProgress(listener: (preparation: VideoPreparation) => void): () => void;
  /** The window was closed the first time while Gallery stays in the notification area: the UI says so, then hides it. */
  onCloseRequested(listener: () => void): () => void;
}
