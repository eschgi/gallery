//! The values the core hands to the app, and the app to the UI as JSON (camelCase).
//!
//! This is the contract between the three parts: `ui/src/api/types.ts` mirrors every type here, field for field. A
//! change here is a change there in the same commit.

use serde::{Deserialize, Serialize};

/// What an item is: a photo or a video.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ItemKind {
    Photo,
    Video,
}

/// Where an item's date taken came from, the most trusted first (`docs/architecture.md`, *The date taken*).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TakenSource {
    /// EXIF `DateTimeOriginal`.
    ExifOriginal,
    /// EXIF `DateTimeDigitized`.
    ExifDigitized,
    /// QuickTime's `com.apple.quicktime.creationdate`, which carries its zone.
    QuickTimeCreationDate,
    /// The `mvhd` box's creation time, UTC by the standard.
    QuickTimeMovieHeader,
    /// A date in the file's name.
    FileName,
    /// The file's modified time, when nothing else tells.
    FileModified,
}

/// What the timeline is sorted by.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum SortField {
    #[default]
    Taken,
    Modified,
    Added,
    Name,
    Size,
}

/// Newest (largest, Z) first, or oldest (smallest, A) first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum SortOrder {
    #[default]
    Desc,
    Asc,
}

/// Which items the timeline shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ShowFilter {
    #[default]
    All,
    Photos,
    Videos,
}

/// How the timeline groups its items when sorted by a date: each day under its heading, or each month's days together
/// under the month's. The core groups into days alone (`Timeline`); the UI runs a month's days together.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum GroupBy {
    #[default]
    Day,
    Month,
}

/// An album: one of the user's own, or one the scan found for a folder. JSON: `{ "kind": "own", "id": 3 }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AlbumRef {
    Own { id: i64 },
    Folder { id: i64 },
}

/// What the timeline (or an album's page) asks for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TimelineQuery {
    pub sort: SortField,
    pub order: SortOrder,
    pub show: ShowFilter,
    /// Only this album's items, when set.
    pub album: Option<AlbumRef>,
}

/// One item of the timeline, as a tuple so that 100,000 of them stay small:
/// `[id, aspect ratio × 1000 (as displayed, the orientation applied), 0 photo | 1 video, a video's length in ms (0 for
/// a photo), the minute of the day of the sorted date (0–1439), stamp]`. The stamp changes when the file changes; the
/// UI puts it into the thumbnail's address so that a changed file shows its new thumbnail.
pub type TimelineEntry = (i64, u32, u8, u32, u16, i64);

/// The items of one day, or all items in one group when the sort is by name or size.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineGroup {
    /// The day, `2026-11-28`: the date taken's wall-clock day, or the day of the date sorted by. `None` when the
    /// sort is by name or size, which shows one grid.
    pub day: Option<String>,
    pub items: Vec<TimelineEntry>,
}

/// The whole timeline: every item, grouped, in order.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timeline {
    pub total: u32,
    /// Whether the groups are days (date sorts) or one group (name and size).
    pub grouped: bool,
    pub groups: Vec<TimelineGroup>,
}

/// The camera's settings for a photo, as far as its metadata tells.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CameraInfo {
    pub make: Option<String>,
    pub model: Option<String>,
    pub lens: Option<String>,
    pub f_number: Option<f64>,
    /// As photographers write it: `1/250`, `2.5`.
    pub exposure_time: Option<String>,
    pub iso: Option<u32>,
    pub focal_length_mm: Option<f64>,
}

/// Where an item was taken.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub latitude: f64,
    pub longitude: f64,
    pub altitude_m: Option<f64>,
}

/// An album an item is in, for the viewer's details.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumLink {
    #[serde(flatten)]
    pub album: AlbumRef,
    pub name: String,
}

/// Everything the viewer's details show about one item.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemDetails {
    pub id: i64,
    pub kind: ItemKind,
    pub file_name: String,
    /// The file's full path.
    pub path: String,
    /// The folder it is in.
    pub folder_path: String,
    pub size_bytes: u64,
    /// As displayed, the orientation applied.
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<u32>,
    /// `JPEG`, `HEIC`, `PNG`, `MP4`, `MOV`: the file's format, by its content where known, else its extension.
    pub format: String,
    /// The wall-clock time where it was taken, `2026-11-28T16:42:07`.
    pub taken_local: String,
    /// The zone's offset from UTC in minutes, where known.
    pub taken_offset_minutes: Option<i32>,
    pub taken_source: TakenSource,
    /// The file's modified time, RFC 3339 in UTC.
    pub modified_at: String,
    /// When Gallery first found the file, RFC 3339 in UTC.
    pub added_at: String,
    pub camera: Option<CameraInfo>,
    pub location: Option<Location>,
    pub albums: Vec<AlbumLink>,
    /// Whether the WebView shows the original itself (JPEG, PNG, GIF, WebP, AVIF, BMP; MP4, MOV, WebM, M4V). The others
    /// are shown through their preview thumbnail, or opened in the default app.
    pub viewable: bool,
    /// Changes when the file changes, as in the timeline.
    pub stamp: i64,
}

/// An album as its card and its page show it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSummary {
    #[serde(flatten)]
    pub album: AlbumRef,
    pub name: String,
    pub item_count: u32,
    /// The first and last day of its items, `2026-11-01`.
    pub first_day: Option<String>,
    pub last_day: Option<String>,
    pub cover_item_id: Option<i64>,
    pub cover_stamp: Option<i64>,
    /// An album from a folder: the folder's full path.
    pub path: Option<String>,
    /// An album from a folder: the folder it is in, the group it is shown under.
    pub parent_path: Option<String>,
    /// An album of one's own: when its items or name last changed, RFC 3339 in UTC.
    pub changed_at: Option<String>,
    /// An album from a folder the user hid from Albums.
    pub hidden: bool,
}

/// All albums: one's own, the most recently changed first, and those from folders, newest first.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AlbumList {
    pub own: Vec<AlbumSummary>,
    pub folders: Vec<AlbumSummary>,
}

/// The settings, kept in the library's database. The core keeps the UI's choices without reading them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// `system`, `graphite`, `onyx`, `charcoal`, `midnight` or `light`.
    pub theme: String,
    /// The dark theme `system` shows while Windows is dark.
    pub night_theme: String,
    /// `blue`, `violet`, `teal`, `lime`, `amber` or `rose`.
    pub accent: String,
    /// `system`, `en`, `de` or `it`.
    pub language: String,
    pub folder_albums: bool,
    pub watch_folders: bool,
    pub pause_on_battery: bool,
    /// The timeline's row height, 1 (smallest) to 5.
    pub thumbnail_size: u8,
    pub sort: SortField,
    pub order: SortOrder,
    pub show: ShowFilter,
    /// Days or months, while the sort is by a date.
    pub group_by: GroupBy,
    /// The first start is done once the user pressed *Start*.
    pub first_run_done: bool,
    /// How long a slideshow shows a photo, in seconds (1 to 60; the UI offers 3, 5, 10 and 20).
    pub slideshow_seconds: u8,
    /// Whether a slideshow plays its items in a random order.
    pub slideshow_shuffle: bool,
    /// The folder photos and videos from a phone go into; empty until receiving first starts, which makes the default
    /// one (`Pictures\From phone` in the UI's language).
    pub receive_folder: String,
    /// Whether Gallery receives from phones as soon as it starts.
    pub receive_at_start: bool,
    /// Whether closing the window leaves Gallery in the notification area, receiving and watching.
    pub stay_in_tray: bool,
    /// Whether the window, closed the first time, said that Gallery stays in the notification area.
    pub close_hint_shown: bool,
    /// The viewer's volume for videos, 0 to 100.
    pub video_volume: u8,
    /// Whether the viewer plays videos without sound.
    pub video_muted: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "graphite".into(),
            night_theme: "graphite".into(),
            accent: "blue".into(),
            language: "system".into(),
            folder_albums: true,
            watch_folders: true,
            pause_on_battery: true,
            thumbnail_size: 3,
            sort: SortField::Taken,
            order: SortOrder::Desc,
            show: ShowFilter::All,
            group_by: GroupBy::Day,
            first_run_done: false,
            slideshow_seconds: 5,
            slideshow_shuffle: false,
            receive_folder: String::new(),
            receive_at_start: false,
            stay_in_tray: true,
            close_hint_shown: false,
            video_volume: 100,
            video_muted: false,
        }
    }
}

/// A change to some settings; what is absent stays.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub theme: Option<String>,
    pub night_theme: Option<String>,
    pub accent: Option<String>,
    pub language: Option<String>,
    pub folder_albums: Option<bool>,
    pub watch_folders: Option<bool>,
    pub pause_on_battery: Option<bool>,
    pub thumbnail_size: Option<u8>,
    pub sort: Option<SortField>,
    pub order: Option<SortOrder>,
    pub show: Option<ShowFilter>,
    pub group_by: Option<GroupBy>,
    pub first_run_done: Option<bool>,
    pub slideshow_seconds: Option<u8>,
    pub slideshow_shuffle: Option<bool>,
    pub receive_folder: Option<String>,
    pub receive_at_start: Option<bool>,
    pub stay_in_tray: Option<bool>,
    pub close_hint_shown: Option<bool>,
    pub video_volume: Option<u8>,
    pub video_muted: Option<bool>,
}

/// What the indexer is doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IndexState {
    Idle,
    Scanning,
    Reading,
    Thumbnails,
    Paused,
}

/// Why the indexer waits.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PauseReason {
    User,
    Battery,
}

/// The library's state, for the sidebar's card and Settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatus {
    pub state: IndexState,
    /// The items known so far.
    pub items_total: u32,
    /// The items whose metadata is read.
    pub items_read: u32,
    pub thumbnails_total: u32,
    pub thumbnails_done: u32,
    /// The folder being read, while scanning or reading.
    pub current_folder: Option<String>,
    pub paused_reason: Option<PauseReason>,
}

/// A library folder's state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderState {
    UpToDate,
    Indexing,
    /// The folder is not there (a disconnected drive): its items stay, shown as they were.
    Missing,
}

/// A library folder as Settings shows it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFolderInfo {
    pub id: i64,
    pub path: String,
    pub item_count: u32,
    /// The folders below it, itself included, that the scan found.
    pub folder_count: u32,
    pub state: FolderState,
    /// 0 to 1 while indexing.
    pub progress: Option<f64>,
}

/// The photo and video files in a folder and all its subfolders, and the folders, for the first start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FolderCount {
    pub files: u32,
    pub folders: u32,
}

/// What *Copy to…* did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    pub copied: u32,
    /// Files that could not be copied (gone, or unreadable).
    pub failed: u32,
    pub destination: String,
}

/// What *Move to…* did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveReport {
    pub moved: u32,
    /// Files that could not be moved (gone, in use, or not allowed).
    pub failed: u32,
    /// Items already in the folder, left where they are.
    pub already_there: u32,
    /// Whether the folder is in the library. Moved anywhere else, the items left it.
    pub in_library: bool,
    pub destination: String,
}

/// The thumbnails' database.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheInfo {
    pub bytes: u64,
    pub thumbnails: u32,
    pub path: String,
}

/// A video's facts, as its file tells them, and what the viewer needs to play it (`Library::video_info`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    pub duration_ms: Option<u64>,
    /// As displayed, its rotation applied.
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// Frames a second, on average.
    pub frame_rate: Option<f64>,
    /// The picture's format by its name: `H.264`, `HEVC`, `AV1`, `VP9`, `Motion JPEG`, `MPEG-2`, `DV`…
    pub video_codec: Option<String>,
    /// PQ, HLG or Dolby Vision.
    pub hdr: bool,
    /// The whole file's, bits a second.
    pub bit_rate: Option<u64>,
    /// The sound's format by its name: `AAC`, `MP3`, `PCM`, `Dolby Digital`…; `None` without sound.
    pub audio_codec: Option<String>,
    pub audio_channels: Option<u32>,
    pub audio_sample_rate: Option<u32>,
    /// The file's type with its codecs (RFC 6381), as the WebView is asked whether it plays the file as it is
    /// (`canPlayType`): `video/mp4; codecs="avc1.640028, mp4a.40.2"`. `None` for a container the WebView does not read.
    pub mime_type: Option<String>,
    /// Whether the system decodes the picture, so that Gallery can convert the video for the WebView.
    pub convertible: bool,
    /// Whether it decodes the sound too: converted without it, a video plays silent.
    pub audio_convertible: bool,
    /// What the system lacks to decode the picture, where Microsoft offers it.
    pub missing: Option<MissingCodec>,
}

/// What Windows lacks to decode a video: an extension from the Microsoft Store, or its media features.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MissingCodec {
    /// *HEVC Video Extensions*.
    Hevc,
    /// *AV1 Video Extension*.
    Av1,
    /// *VP9 Video Extensions*.
    Vp9,
    /// *MPEG-2 Video Extension*.
    Mpeg2,
    /// Windows' media features themselves: an N edition without its *Media Feature Pack*.
    MediaFeaturePack,
}

/// A video converted for the WebView, or on its way there (`Library::prepare_video`; the event `video-progress`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoPreparation {
    pub item_id: i64,
    pub state: PreparationState,
    /// While it is prepared, 0 to 1.
    pub progress: f32,
    /// Once it is ready: the converted copy, which the WebView plays.
    pub path: Option<String>,
    /// Once it failed: why.
    pub error: Option<crate::ErrorCode>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PreparationState {
    Preparing,
    Ready,
    Failed,
}

/// The videos converted for the WebView, kept to play them again at once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoCacheInfo {
    pub bytes: u64,
    pub videos: u32,
    /// The most kept: beyond it, the copies played longest ago go.
    pub limit_bytes: u64,
}

/// A video's frame, saved as a photo beside it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedFrame {
    pub path: String,
    pub file_name: String,
}

/// What changed in the library, so that the UI fetches it again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LibraryChange {
    pub items: bool,
    pub albums: bool,
    pub folders: bool,
}

/// What the core tells the app, which passes it on to the UI as the events `index-status`, `library-changed`,
/// `receive-status` and `video-progress`.
#[derive(Debug, Clone, PartialEq)]
pub enum LibraryEvent {
    Status(IndexStatus),
    Changed(LibraryChange),
    /// Receiving from phones changed: started or stopped, a phone sent, a file arrived (`receive-status`).
    Receive(ReceiveStatus),
    /// A video being converted for the WebView came further, is ready or failed (`video-progress`).
    Video(VideoPreparation),
}

/// A known folder the first start suggests.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SuggestedFolderKind {
    Pictures,
    Videos,
    OneDrivePictures,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedFolder {
    pub kind: SuggestedFolderKind,
    pub path: String,
    /// The name Windows shows for it in its language (*Bilder*, *Immagini*).
    pub display_name: String,
}

/// The system the app runs on, for the first start, the language and the About section. The app fills it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub version: String,
    /// `windows`, `macos` or `linux`.
    pub platform: String,
    /// The display languages, preferred first: `["de-CH", "en-US"]`.
    pub ui_languages: Vec<String>,
    /// The regional format dates and numbers follow: `de-CH`.
    pub region_locale: String,
    pub data_dir: String,
    pub suggested_folders: Vec<SuggestedFolder>,
}

/// The kind of phone a session sends from, as its browser tells.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DeviceKind {
    IPhone,
    IPad,
    Android,
    Other,
}

/// Whether Gallery receives from phones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReceiveState {
    Off,
    On,
    /// It was to start and could not: [`ReceiveStatus::failure`] says why.
    Failed,
}

/// Why receiving could not start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReceiveFailure {
    /// Another program, or another Gallery, listens on the port.
    PortInUse,
    /// The upload folder cannot be made or written to.
    Folder,
    Other,
}

/// How a network reaches this PC.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NetworkKind {
    Wifi,
    Ethernet,
    Other,
}

/// An address of this PC that a phone on the same network reaches, the likeliest one first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveAddress {
    /// `172.20.10.4`.
    pub address: String,
    /// What the phone opens: `http://172.20.10.4:27330`.
    pub url: String,
    /// The Wi-Fi's name, a phone's hotspot's too, when the system tells it.
    pub network: Option<String>,
    /// The adapter's name: *WLAN*, *Ethernet*.
    pub interface: String,
    pub kind: NetworkKind,
    /// Whether Windows treats the network as public, which its firewall asks about separately.
    pub public: Option<bool>,
}

/// A file a phone is sending now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendingFile {
    pub id: String,
    pub name: String,
    pub size_bytes: u64,
    pub received_bytes: u64,
}

/// A phone that sends now, with the batch it chose.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendingPhone {
    /// Tells the phones apart; not its session's secret.
    pub id: String,
    pub device: DeviceKind,
    pub files_done: u32,
    pub files_total: u32,
    pub bytes_done: u64,
    pub bytes_total: u64,
    /// At the speed of the last moments; none until that is known.
    pub seconds_left: Option<u32>,
    pub files: Vec<SendingFile>,
}

/// A file that arrived.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceivedFile {
    pub id: String,
    /// Its name in the upload folder.
    pub name: String,
    pub size_bytes: u64,
    pub kind: ItemKind,
    pub received_at: String,
    pub device: DeviceKind,
    /// The folder held this very file already: it was not kept twice.
    pub duplicate: bool,
    /// Its item, once the library has read it.
    pub item_id: Option<i64>,
    pub stamp: Option<i64>,
}

/// Receiving from phones, for the page *From phone*.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveStatus {
    pub state: ReceiveState,
    pub failure: Option<ReceiveFailure>,
    pub port: u16,
    /// The upload folder.
    pub folder: String,
    pub addresses: Vec<ReceiveAddress>,
    /// Whether a phone gives a password before it sends.
    pub password: bool,
    /// The PC's name, as the phone's page shows it.
    pub computer_name: String,
    pub sending: Vec<SendingPhone>,
    /// The latest files that arrived, the newest first.
    pub received: Vec<ReceivedFile>,
    /// The files that arrived in the last week and were kept: those already there are not counted.
    pub received_this_week: u32,
}
