// The values the app hands to the UI. Mirrors core/src/model.rs field for field: a change there is a change here in the
// same commit.

export type ItemKind = "photo" | "video";

/** What any file is, by its extension: for its icon, the search's kinds and what receiving does with it. */
export type FileKind =
  | "photo"
  | "video"
  | "pdf"
  | "document"
  | "spreadsheet"
  | "presentation"
  | "audio"
  | "archive"
  /** A program, an installer, a script or a shortcut: what Gallery holds until the user keeps it. */
  | "program"
  | "other";

/** Where an item's date taken came from, the most trusted first. */
export type TakenSource =
  | "exifOriginal"
  | "exifDigitized"
  | "quickTimeCreationDate"
  | "quickTimeMovieHeader"
  | "fileName"
  | "fileModified";

export type SortField = "taken" | "modified" | "added" | "name" | "size";
export type SortOrder = "desc" | "asc";
export type ShowFilter = "all" | "photos" | "videos";
/** How the timeline groups its items while sorted by a date: each day, or each month's days together. */
export type GroupBy = "day" | "month";

export type AlbumRef = { kind: "own"; id: number } | { kind: "folder"; id: number };

export interface TimelineQuery {
  sort: SortField;
  order: SortOrder;
  show: ShowFilter;
  /** Only this album's items, when set. */
  album: AlbumRef | null;
  /** Only the items a search found, when set (the page of a search's results). */
  search?: SearchFilter | null;
}

/**
 * One item of the timeline: id, aspect ratio × 1000 (as displayed), 0 photo | 1 video, a video's length in ms (0 for a
 * photo), the minute of the day of the sorted date, and a stamp that changes when the file changes.
 */
export type TimelineEntry = [id: number, aspectMilli: number, kind: 0 | 1, durationMs: number, minuteOfDay: number, stamp: number];

export interface TimelineGroup {
  /** `2026-11-28`; null when the sort is by name or size, which shows one grid. */
  day: string | null;
  items: TimelineEntry[];
}

export interface Timeline {
  total: number;
  grouped: boolean;
  groups: TimelineGroup[];
}

export interface CameraInfo {
  make: string | null;
  model: string | null;
  lens: string | null;
  fNumber: number | null;
  /** `1/250`, `2.5`. */
  exposureTime: string | null;
  iso: number | null;
  focalLengthMm: number | null;
}

export interface Location {
  latitude: number;
  longitude: number;
  altitudeM: number | null;
}

export type AlbumLink = AlbumRef & { name: string };

export interface ItemDetails {
  id: number;
  kind: ItemKind;
  fileName: string;
  path: string;
  folderPath: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** `JPEG`, `HEIC`, `MP4`… */
  format: string;
  /** The wall-clock time where it was taken, `2026-11-28T16:42:07`. */
  takenLocal: string;
  takenOffsetMinutes: number | null;
  takenSource: TakenSource;
  /** RFC 3339, UTC. */
  modifiedAt: string;
  /** RFC 3339, UTC. */
  addedAt: string;
  camera: CameraInfo | null;
  location: Location | null;
  albums: AlbumLink[];
  /** The WebView shows the original itself; otherwise the preview thumbnail stands in. */
  viewable: boolean;
  stamp: number;
}

export type AlbumSummary = AlbumRef & {
  name: string;
  itemCount: number;
  firstDay: string | null;
  lastDay: string | null;
  coverItemId: number | null;
  coverStamp: number | null;
  /** An album from a folder: the folder. */
  path: string | null;
  /** An album from a folder: the folder it is in, the group it is shown under. */
  parentPath: string | null;
  /** An album of one's own: when it last changed, RFC 3339. */
  changedAt: string | null;
  hidden: boolean;
};

export interface AlbumList {
  own: AlbumSummary[];
  folders: AlbumSummary[];
}

export type ThemeChoice = "system" | "graphite" | "onyx" | "charcoal" | "midnight" | "light";
export type DarkTheme = "graphite" | "onyx" | "charcoal" | "midnight";
export type Accent = "blue" | "violet" | "teal" | "lime" | "amber" | "rose";
export type LanguageChoice = "system" | "en" | "de" | "it";

export interface Settings {
  /** ThemeChoice; the core keeps it as text. */
  theme: string;
  /** DarkTheme. */
  nightTheme: string;
  /** Accent. */
  accent: string;
  /** LanguageChoice. */
  language: string;
  folderAlbums: boolean;
  watchFolders: boolean;
  pauseOnBattery: boolean;
  /** 1 (smallest) to 5. */
  thumbnailSize: number;
  sort: SortField;
  order: SortOrder;
  show: ShowFilter;
  /** Days or months, while the sort is by a date. */
  groupBy: GroupBy;
  firstRunDone: boolean;
  /** How long a slideshow shows a photo, in seconds: 3, 5, 10 or 20. */
  slideshowSeconds: number;
  slideshowShuffle: boolean;
  /** The folder photos and videos from a phone go into; empty until receiving first starts and makes the default one. */
  receiveFolder: string;
  /** The folder every other file from a phone goes into (`Downloads\From phone`); empty until receiving first starts. */
  receiveFilesFolder: string;
  receiveAtStart: boolean;
  /** Closing the window leaves Gallery in the notification area, receiving and watching. */
  stayInTray: boolean;
  /** The window, closed the first time, said that Gallery stays in the notification area. */
  closeHintShown: boolean;
  /** The viewer's volume for videos, 0 to 100. */
  videoVolume: number;
  /** The viewer plays videos without sound. */
  videoMuted: boolean;
  /** What was searched for lately, the latest first (at most 5). */
  recentSearches: string[];
}

export type SettingsPatch = Partial<Settings>;

/** What Windows lacks to decode a video: an extension from the Microsoft Store, or its media features (Windows N). */
export type MissingCodec = "hevc" | "av1" | "vp9" | "mpeg2" | "mediaFeaturePack";

/** A video's facts, and what the viewer needs to play it. */
export interface VideoInfo {
  durationMs: number | null;
  /** As displayed. */
  width: number | null;
  height: number | null;
  /** Frames a second, on average. */
  frameRate: number | null;
  /** `H.264`, `HEVC`, `AV1`, `Motion JPEG`… */
  videoCodec: string | null;
  /** PQ, HLG or Dolby Vision. */
  hdr: boolean;
  /** The whole file's, bits a second. */
  bitRate: number | null;
  /** `AAC`, `PCM`, `Dolby Digital`…; null without sound. */
  audioCodec: string | null;
  audioChannels: number | null;
  audioSampleRate: number | null;
  /** The file's type with its codecs, as the WebView is asked whether it plays it (`canPlayType`); null for a container it does not read. */
  mimeType: string | null;
  /** The system decodes the picture: Gallery can convert the video for the window. */
  convertible: boolean;
  /** It decodes the sound too; converted without it, the video plays silent. */
  audioConvertible: boolean;
  missing: MissingCodec | null;
}

export type PreparationState = "preparing" | "ready" | "failed";

/** A video converted for the window, or on its way there (the event `video-progress`). */
export interface VideoPreparation {
  itemId: number;
  state: PreparationState;
  /** While preparing, 0 to 1. */
  progress: number;
  /** Once ready: the converted copy. */
  path: string | null;
  /** Once failed: why. */
  error: ErrorCode | null;
}

/** The converted videos kept to play them again at once. */
export interface VideoCacheInfo {
  bytes: number;
  videos: number;
  /** Beyond it, the copies played longest ago go. */
  limitBytes: number;
}

/** A video's frame saved as a photo beside it. */
export interface SavedFrame {
  path: string;
  fileName: string;
}

export type IndexState = "idle" | "scanning" | "reading" | "thumbnails" | "paused";
export type PauseReason = "user" | "battery";

export interface IndexStatus {
  state: IndexState;
  itemsTotal: number;
  itemsRead: number;
  thumbnailsTotal: number;
  thumbnailsDone: number;
  currentFolder: string | null;
  pausedReason: PauseReason | null;
}

export type FolderState = "upToDate" | "indexing" | "missing";

export interface LibraryFolderInfo {
  id: number;
  path: string;
  itemCount: number;
  folderCount: number;
  state: FolderState;
  progress: number | null;
}

export interface FolderCount {
  files: number;
  folders: number;
}

export interface CopyReport {
  copied: number;
  failed: number;
  destination: string;
}

/** What *Move to…* did. */
export interface MoveReport {
  moved: number;
  /** Files that could not be moved (gone, in use, or not allowed). */
  failed: number;
  /** Items already in the folder, left where they are. */
  alreadyThere: number;
  /** Whether the folder is in the library. Moved anywhere else, the items left it. */
  inLibrary: boolean;
  destination: string;
}

export interface CacheInfo {
  bytes: number;
  thumbnails: number;
  path: string;
}

export interface LibraryChange {
  items: boolean;
  albums: boolean;
  folders: boolean;
}

export type SuggestedFolderKind = "pictures" | "videos" | "oneDrivePictures";

export interface SuggestedFolder {
  kind: SuggestedFolderKind;
  path: string;
  /** The name Windows shows for it in its language. */
  displayName: string;
}

/** Whether Gallery starts with Windows (`app/src/autostart.rs`). */
export interface StartupState {
  /** Whether this Gallery can: not a portable copy, a development build, or Gallery off Windows. */
  available: boolean;
  /** Whether it does, as Windows' Startup apps has it. */
  enabled: boolean;
}

export interface SystemInfo {
  version: string;
  /** `windows`, `macos` or `linux`. */
  platform: string;
  /** The display languages, preferred first: `["de-CH", "en-US"]`. */
  uiLanguages: string[];
  /** The regional format dates and numbers follow: `de-CH`. */
  regionLocale: string;
  dataDir: string;
  suggestedFolders: SuggestedFolder[];
}

export type ErrorCode = "notFound" | "invalid" | "database" | "io" | "decode" | "other";

/** What a command rejects with. The UI words it by its code; the message is for the log. */
export interface CommandError {
  code: ErrorCode;
  message: string;
}

/* Receiving from a phone */

export type DeviceKind = "iPhone" | "iPad" | "android" | "other";
export type ReceiveState = "off" | "on" | "failed";
export type ReceiveFailure = "portInUse" | "folder" | "other";
export type NetworkKind = "wifi" | "ethernet" | "other";

/** An address of this PC that a phone on the same network reaches, the likeliest one first. */
export interface ReceiveAddress {
  address: string;
  /** What the phone opens: `http://172.20.10.4:27330`. */
  url: string;
  /** The Wi-Fi's name, a phone's hotspot's too, when the system tells it. */
  network: string | null;
  /** The adapter's name: WLAN, Ethernet. */
  interface: string;
  kind: NetworkKind;
  /** Whether Windows treats the network as public, which its firewall asks about separately. */
  public: boolean | null;
}

export interface SendingFile {
  id: string;
  name: string;
  kind: FileKind;
  sizeBytes: number;
  receivedBytes: number;
}

/** A phone that sends now, with the batch it chose. */
export interface SendingPhone {
  id: string;
  device: DeviceKind;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  secondsLeft: number | null;
  /** The files it chose at once: those of them that arrived carry it too. */
  batch: string | null;
  files: SendingFile[];
}

/**
 * Where a file from a phone went: a photo or a video into the upload folder (the timeline), any other file into the
 * files folder (the page Files), a program, a script or a shortcut held in Gallery's data folder until it is kept.
 */
export type ReceivedPlace = "library" | "files" | "held";

/** A file that arrived and is still there: one deleted since leaves the list. */
export interface ReceivedFile {
  id: string;
  /** Its name in its folder. */
  name: string;
  sizeBytes: number;
  kind: FileKind;
  place: ReceivedPlace;
  receivedAt: string;
  device: DeviceKind;
  /** The phone that sent it, as SendingPhone.id tells it. */
  sender: string;
  /** The files the phone chose at once: the page shows them as one delivery. */
  batch: string | null;
  /** The folder held this very file already: it was not kept twice. */
  duplicate: boolean;
  /** Its item, once the library has read it. */
  itemId: number | null;
  stamp: number | null;
}

export interface ReceiveStatus {
  state: ReceiveState;
  failure: ReceiveFailure | null;
  port: number;
  /** The upload folder, for photos and videos. */
  folder: string;
  /** The folder for every other file. */
  filesFolder: string;
  addresses: ReceiveAddress[];
  /** Whether a phone gives a password before it sends. */
  password: boolean;
  computerName: string;
  sending: SendingPhone[];
  /** The latest files that arrived and are still there, the newest first, and every file held. */
  received: ReceivedFile[];
  /** The files that arrived in the last week, were kept and are still there: those already there are not counted. */
  receivedThisWeek: number;
}

/** A file in the files folder, for the page Files and the search. */
export interface FileEntry {
  name: string;
  sizeBytes: number;
  kind: FileKind;
  /** When it came into the folder, RFC 3339 in UTC. */
  addedAt: string;
  /** That day on this PC's clock, `2026-11-29`: the page groups by it. */
  addedDay: string;
  modifiedAt: string;
  /** Changes when the file changes, so that its thumbnail is asked for again. */
  stamp: number;
  /** The phone it came from, while the list of what arrived (a week) tells. */
  device: DeviceKind | null;
}

/** The files folder and what it holds, the newest first. */
export interface FileList {
  /** Empty until receiving first started and made it. */
  folder: string;
  files: FileEntry[];
}

/** What files' operations did. */
export interface FilesReport {
  done: number;
  failed: number;
  destination: string | null;
}

/**
 * What a search looks for: every word of the text, ignoring case and accents, in an album's name, an item's file name,
 * folders, camera or albums, a file's name; the filters narrow it further.
 */
export interface SearchFilter {
  text: string;
  /** Taken (an item) or added (a file) on these days, both included: `2026-11-01`. */
  fromDay?: string | null;
  toDay?: string | null;
  /** As CameraCount.camera names it; only items have one. */
  camera?: string | null;
  /** Lowercase without its dot: `pdf`. */
  extension?: string | null;
}

export interface SearchQuery {
  filter: SearchFilter;
  /** Which items it lists; it counts them all. */
  show: ShowFilter;
  /** At most this many items, the latest taken first. */
  limit: number;
}

export interface SearchResults {
  albums: AlbumSummary[];
  photos: number;
  videos: number;
  /** The latest items found, grouped into days. */
  items: TimelineGroup[];
  files: FileEntry[];
}

export interface MonthCount {
  /** `2026-11`. */
  month: string;
  count: number;
}

/** A camera: its model as the metadata names it, else its make. */
export interface CameraCount {
  camera: string;
  make: string | null;
  count: number;
}

export interface ExtensionCount {
  extension: string;
  items: number;
  files: number;
}

/** What there is to search, for the search window's suggestions. */
export interface SearchOverview {
  photos: number;
  videos: number;
  albums: number;
  files: number;
  /** The newest first. */
  months: MonthCount[];
  /** The most used first. */
  cameras: CameraCount[];
  /** The most used first. */
  extensions: ExtensionCount[];
}
