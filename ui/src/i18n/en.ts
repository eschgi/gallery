// The UI's words in English: the source the German and Italian dictionaries are typed by. A string that holds a number
// is a function that picks its plural through Intl.PluralRules (Formatter.plural); a day or a month reaches a function
// as a sentence writes it (Formatter.day, Formatter.month).

import type {
  DeviceKind,
  ErrorCode,
  GroupBy,
  ItemKind,
  MissingCodec,
  NetworkKind,
  ReceiveState,
  TakenSource,
} from "../api/types";
import type { Formatter } from "./format";

function thing(kind: ItemKind): string {
  return kind === "video" ? "video" : "photo";
}

export function makeEn(f: Formatter) {
  const n = f.number;
  const one = (count: number) => f.plural(count) === "one";
  const items = (count: number) => (one(count) ? `${n(count)} item` : `${n(count)} items`);
  const folders = (count: number) => (one(count) ? `${n(count)} folder` : `${n(count)} folders`);
  const files = (count: number) => (one(count) ? `${n(count)} file` : `${n(count)} files`);
  const albums = (count: number) => (one(count) ? `${n(count)} album` : `${n(count)} albums`);

  return {
    loadFailed: "Gallery could not open its library.",
    tryAgain: "Try again",
    errors: {
      notFound: "It is no longer there.",
      invalid: "That cannot be done.",
      database: "The library could not be read or saved.",
      io: "A file or folder could not be read or written.",
      decode: "The file could not be read.",
      other: "Something went wrong.",
    } satisfies Record<ErrorCode, string>,

    // Sidebar and searching albums
    searchAlbums: "Search albums",
    searchShortcut: "Ctrl K",
    clearSearch: "Clear the search",
    albumsFound: "Albums found",
    noAlbumMatches: (query: string) => `No album matches “${query}”`,
    showAllInAlbums: (count: number) => `Show all ${n(count)} in Albums`,
    openAlbums: "Open Albums",
    timeline: "Timeline",
    albums: "Albums",
    recentAlbums: "Recent albums",
    newAlbum: "New album",
    settings: "Settings",
    folder: "Folder",

    // The library's state
    upToDate: "Up to date",
    indexing: "Indexing",
    makingThumbnails: "Making thumbnails",
    paused: "Paused",
    itemsOf: (done: number, total: number) => `${n(done)} of ${items(total)}`,
    thumbnailsOf: (done: number, total: number) =>
      one(total) ? `${n(done)} of ${n(total)} thumbnail` : `${n(done)} of ${n(total)} thumbnails`,
    itemsFound: (count: number) => `${items(count)} found`,
    lookingIn: (path: string) => `Looking in ${path}`,
    readingFolder: (path: string) => `Reading ${path}`,
    pausedByUser: "Paused until you go on",
    pausedOnBattery: "Waits until the PC is plugged in",
    libraryItems: (itemCount: number, folderCount: number) => `${items(itemCount)} in ${folders(folderCount)}`,
    watching: "Watching for new files",
    pauseIndexing: "Pause indexing",
    resumeIndexing: "Go on indexing",

    // The timeline's top bar
    items,
    show: "Show",
    showAll: "All",
    showPhotos: "Photos",
    showVideos: "Videos",
    sortBy: "Sort by",
    sortFields: {
      taken: "Date taken",
      modified: "Date modified",
      added: "Date added",
      name: "Name",
      size: "File size",
    },
    sortDetails: {
      taken: "From the photo’s or video’s own data",
      modified: "When the file last changed",
      added: "When Gallery first found it",
      name: "The file name",
      size: "How large the file is",
    },
    order: "Order",
    orders: {
      newest: "Newest first",
      oldest: "Oldest first",
      az: "A to Z",
      za: "Z to A",
      largest: "Largest first",
      smallest: "Smallest first",
    },
    groupBy: "Group by",
    groupings: { day: "Day", month: "Month" } satisfies Record<GroupBy, string>,
    sortNote: "The dates group the timeline into days or months. Name and size show one grid.",
    sortLabel: (field: string, order: string) => `Sort: ${field}, ${order}`,
    thumbnailSize: "Thumbnail size",

    // A selection
    clearSelection: "Clear the selection",
    selected: (count: number) => `${n(count)} selected`,
    fromDay: (day: string) => `from ${day}`,
    fromMonth: (month: string) => `from ${month}`,
    fromDays: (count: number) => (one(count) ? `from ${n(count)} day` : `from ${n(count)} days`),
    addToAlbum: "Add to album",
    copyTo: "Copy to…",
    moveTo: "Move to…",
    showInExplorer: "Show in Explorer",
    moveToRecycleBin: "Move to the Recycle Bin",
    removeFromAlbum: "Remove from album",

    // Adding to an album
    addItemsTo: (count: number) => `Add ${items(count)} to`,
    findOrName: "Find or name an album",
    newAlbumNamed: (name: string) => `New album “${name}”`,
    madeWith: (count: number) => (one(count) ? "Made with this item" : `Made with these ${n(count)} items`),
    noneOfYours: (query: string) => `None of your albums matches “${query}”`,
    untitledAlbum: "Untitled album",
    noAlbumsYet: "You have no albums of your own yet.",
    folderHint: "Albums from folders follow their folder: Copy to… and Move to… put items into one.",

    // Confirmations
    added: (count: number, album: string) => `Added ${items(count)} to ${album}`,
    openAlbum: "Open album",
    dismiss: "Dismiss",
    copied: (count: number, destination: string) => `Copied ${items(count)} to ${destination}`,
    copyFailed: (count: number) => `${n(count)} could not be copied`,
    moved: (count: number, destination: string) => `Moved ${items(count)} to ${destination}`,
    moveFailed: (count: number) => `${n(count)} could not be moved`,
    movedAlreadyThere: (count: number) => `${n(count)} already there`,
    alreadyIn: (destination: string) => `Already in ${destination}`,
    movedOutside: (count: number): string =>
      one(count)
        ? "That folder is not in the library, so Gallery no longer shows it."
        : "That folder is not in the library, so Gallery no longer shows them.",
    recycled: (count: number) => `Moved ${items(count)} to the Recycle Bin`,
    removedFrom: (count: number, album: string) => `Removed ${items(count)} from ${album}`,
    pathCopied: "Copied the path",
    thumbnailsCleared: "The thumbnails are made again in the background.",
    albumDeleted: (name: string) => `Deleted the album “${name}”`,
    recycleQuestion: (count: number) =>
      one(count) ? "Move this item to the Recycle Bin?" : `Move ${n(count)} items to the Recycle Bin?`,
    recycleDetail: (count: number): string =>
      one(count) ? "You can put it back from the Recycle Bin." : "You can put them back from the Recycle Bin.",
    cancel: "Cancel",

    // Days, months and items
    /** Beside a day's or a month's heading. */
    groupCount: (count: number, selectedCount: number) =>
      selectedCount > 0 ? `${items(count)} · ${n(selectedCount)} selected` : items(count),
    selectDay: (count: number, day: string) =>
      one(count) ? `Select the item of ${day}` : `Select all ${n(count)} items of ${day}`,
    deselectDay: (count: number, day: string) =>
      one(count) ? `Deselect the item of ${day}` : `Deselect all ${n(count)} items of ${day}`,
    selectMonth: (count: number, month: string) =>
      one(count) ? `Select the item of ${month}` : `Select all ${n(count)} items of ${month}`,
    deselectMonth: (count: number, month: string) =>
      one(count) ? `Deselect the item of ${month}` : `Deselect all ${n(count)} items of ${month}`,
    itemLabel: (kind: ItemKind, day: string | null, time: string) =>
      day ? `${kind === "video" ? "Video" : "Photo"} of ${day}, ${time}` : `${kind === "video" ? "Video" : "Photo"}, ${time}`,
    selectItem: (kind: ItemKind, time: string) => `Select the ${thing(kind)} of ${time}`,
    deselectItem: (kind: ItemKind, time: string) => `Deselect the ${thing(kind)} of ${time}`,
    emptyLibraryTitle: "No photos or videos yet",
    emptyLibraryText: "Add a folder, and Gallery shows the photos and videos in it and in all its subfolders.",
    emptyIndexingText: "The first photos and videos show up here as they are read.",
    nothingToShow: { photos: "No photos here", videos: "No videos here" },
    years: "Years",

    // The viewer
    backToTimeline: "Back to the timeline",
    backToAlbum: (name: string) => `Back to ${name}`,
    positionOf: (position: number, count: number) => `${n(position)} of ${n(count)}`,
    previous: "Previous",
    next: "Next",
    details: "Details",
    hideDetails: "Hide the details",
    openInDefaultApp: "Open in the default app",
    play: "Play",
    pause: "Pause",
    mute: "Mute",
    unmute: "Unmute",
    fullScreen: "Full screen",
    exitFullScreen: "Exit full screen",
    position: "Position",
    cannotPlay: "This video cannot be played here.",

    // The video player
    back10: "Back 10 seconds",
    forward10: "Forward 10 seconds",
    showTimeLeft: "Show the time left",
    showTimePlayed: "Show the time played",
    speed: "Speed",
    speedNormal: "Normal",
    speedValue: (rate: number) => `${f.decimal(rate, 2)}×`,
    repeat: "Repeat",
    saveFrame: "Save this frame as a photo",
    frameSaved: (name: string) => `Saved as ${name}, beside the video`,
    volume: "Volume",
    keyboardShortcuts: "Keyboard shortcuts",
    keyNames: { space: "Space", shift: "Shift", esc: "Esc" },
    keys: {
      playPause: "Play or pause",
      seekShort: "5 seconds back or forward",
      seekLong: "10 seconds back or forward",
      frame: "One frame back or forward, when paused",
      volume: "Volume",
      mute: "Mute or sound on",
      speed: "Slower or faster",
      repeat: "Repeat the video",
      previousNext: "The previous or next item",
      fullScreen: "Full screen",
      exitFullScreen: "Leave full screen",
      shortcuts: "Show these keys",
    },
    preparing: "Preparing for playback…",
    preparingWhat: (codec: string | null, format: string) =>
      codec
        ? `${codec} in ${format}: Gallery converts it once with Windows’ own codecs and then plays it straight away. The file itself stays as it is.`
        : "Gallery converts this video once with Windows’ own codecs and then plays it straight away. The file itself stays as it is.",
    preparingSilent: (sound: string) => `Windows can’t decode its ${sound} sound, so it plays without it.`,
    prepareFailed: "Gallery couldn’t prepare this video for playback.",
    cannotPlayTitle: "Gallery can’t play this video",
    windowsCannotPlay: "Windows can’t play this video yet",
    missingCodec: {
      hevc: "It’s HEVC (H.265), the format iPhones record in. Once Windows has Microsoft’s HEVC Video Extensions, Gallery plays it here and shows its thumbnail.",
      av1: "It’s AV1. Once Windows has Microsoft’s AV1 Video Extension, Gallery plays it here and shows its thumbnail.",
      vp9: "It’s VP9. Once Windows has Microsoft’s VP9 Video Extensions, Gallery plays it here and shows its thumbnail.",
      mpeg2: "It’s MPEG-2. Once Windows has Microsoft’s MPEG-2 Video Extension, Gallery plays it here and shows its thumbnail.",
      mediaFeaturePack:
        "This edition of Windows comes without its media features. Once its Media Feature Pack is added in Settings, under Optional features, Gallery plays videos like this one here.",
    } satisfies Record<MissingCodec, string>,
    getCodec: {
      hevc: "Get them in the Microsoft Store",
      av1: "Get it in the Microsoft Store",
      vp9: "Get them in the Microsoft Store",
      mpeg2: "Get it in the Microsoft Store",
      mediaFeaturePack: "Open Settings",
    } satisfies Record<MissingCodec, string>,

    // The slideshow
    slideshow: "Slideshow",
    endSlideshow: "End the slideshow",
    timePerPhoto: "Time per photo",
    shuffle: "Shuffle",
    taken: "Taken",
    camera: "Camera",
    video: "Video",
    framesPerSecond: (rate: string) => `${rate} frames a second`,
    megabitsPerSecond: (value: string) => `${value} Mbit/s`,
    kilohertz: (value: string) => `${value} kHz`,
    sound: (line: string) => `Sound: ${line}`,
    noSound: "No sound",
    channels: (count: number) =>
      count === 1 ? "mono" : count === 2 ? "stereo" : count === 6 ? "5.1" : `${n(count)} channels`,
    playback: {
      direct: "Plays in Gallery as it is",
      convert: "Converted for playback with Windows’ codecs",
      unsupported: "Gallery can’t play it",
      missing: "Windows lacks its decoder",
    },
    file: "File",
    location: "Location",
    modified: "Modified",
    addedOn: "Added",
    takenSource: {
      exifOriginal: "From the photo’s EXIF date",
      exifDigitized: "From the photo’s EXIF digitized date",
      quickTimeCreationDate: "From the video’s QuickTime creation date",
      quickTimeMovieHeader: "From the video’s QuickTime header",
      fileName: "From the file name",
      fileModified: "From the file’s date modified",
    } satisfies Record<TakenSource, string>,
    aboveSeaLevel: (height: string) => `${height} above sea level`,
    belowSeaLevel: (depth: string) => `${depth} below sea level`,
    openInMap: "Open in a map",
    copyPath: "Copy path",
    add: "Add",
    compass: { north: "N", south: "S", east: "E", west: "W" },
    detailsFailed: "The details could not be read.",
    megapixels: (value: string) => `${value} MP`,

    // Albums
    albumCount: albums,
    albumsMatch: (count: number, query: string) =>
      one(count) ? `${n(count)} album matches “${query}”` : `${n(count)} albums match “${query}”`,
    allAlbums: "All",
    myAlbums: "My albums",
    fromFolders: "From folders",
    albumSort: { newest: "Newest first", oldest: "Oldest first", name: "Name" },
    showAllAlbums: (count: number) => `Show all ${n(count)}`,
    fromFoldersNote:
      "Found by themselves: one for each folder with photos or videos, named after it. Each changes with its folder.",
    moreFor: (name: string) => `More for ${name}`,
    rename: "Rename",
    deleteAlbum: "Delete album",
    hideAlbum: "Hide album",
    showAlbumAgain: "Show again",
    showHidden: (count: number) => (one(count) ? `Show ${n(count)} hidden album` : `Show ${n(count)} hidden albums`),
    hideHidden: "Hide the hidden albums",
    hidden: "Hidden",
    searchHelp: "Search finds albums by their name, their folder and their dates.",
    noOwnAlbumsTitle: "No albums of your own yet",
    noOwnAlbumsText: "Select photos and videos in the timeline, then choose Add to album.",
    folderAlbumsOff: "Albums from folders are switched off in Settings.",
    noFolderAlbums: "No folder with photos or videos yet.",
    albumMeta: (count: number, span: string | null) => (span ? `${items(count)} · ${span}` : items(count)),
    emptyAlbumTitle: "This album is empty",
    emptyAlbumText: "Select photos and videos in the timeline, then choose Add to album.",
    emptyFolderAlbumText: "The folder holds no photos or videos now.",
    albumName: "Name",
    create: "Create",
    renameAlbum: "Rename album",
    save: "Save",
    deleteAlbumQuestion: (name: string) => `Delete the album “${name}”?`,
    deleteAlbumDetail: "Its photos and videos stay where they are: only the album goes.",

    // Settings
    library: "Library",
    libraryNote: "The folders Gallery shows, each with all its subfolders.",
    itemsInFolders: (itemCount: number, folderCount: number) => `${items(itemCount)} in ${folders(folderCount)}`,
    folderIndexing: (fraction: number | null) => (fraction === null ? "Indexing" : `Indexing · ${f.percent(fraction)}`),
    folderMissing: "Not found",
    readAgain: (path: string) => `Read ${path} again`,
    removeFolder: (path: string) => `Remove ${path} from the library`,
    removeFolderQuestion: (path: string) => `Remove ${path} from the library?`,
    removeFolderDetail: "Its photos and videos stay where they are; Gallery no longer shows them.",
    remove: "Remove",
    addFolder: "Add a folder",
    noLibraryFolders: "No folders yet.",
    folderAlbumsSetting: "Albums from folders",
    folderAlbumsDetail: "Every folder with photos or videos is an album of its own, named after it.",
    watchFolders: "Watch the folders",
    watchFoldersDetail: "New, changed and deleted files and folders show up by themselves.",
    pauseOnBattery: "Pause on battery",
    pauseOnBatteryDetail: "Indexing waits until the PC is plugged in.",
    thumbnails: "Thumbnails",
    thumbnailsNote: "Made in the background, the newest first, and kept in one file.",
    forItems: (count: number) => `for ${items(count)}`,
    openTheFolder: "Open the folder",
    makeThemAgain: "Make them again",
    convertedVideos: "Converted videos",
    convertedVideosNote: (limit: string) =>
      `Videos the window can’t play as they are, Gallery converts once with Windows’ own codecs and keeps here, up to ${limit}; the ones played longest ago make way. The files themselves stay as they are.`,
    forVideos: (count: number) => (one(count) ? `for ${n(count)} video` : `for ${n(count)} videos`),
    deleteThem: "Delete them",
    convertedDeleted: "The converted videos are deleted. They’re converted again when they’re played.",
    appearance: "Appearance",
    appearanceNote: "A theme and an accent colour. Photos and videos always open on black.",
    theme: "Theme",
    accent: "Accent",
    themes: {
      system: "Same as Windows",
      graphite: "Graphite",
      onyx: "Onyx",
      charcoal: "Charcoal",
      midnight: "Midnight",
      light: "Paper",
    },
    accents: { blue: "Blue", violet: "Violet", teal: "Teal", lime: "Lime", amber: "Amber", rose: "Rose" },
    language: "Language",
    languageNote: "The app’s words. Dates and numbers follow Windows’ regional format.",
    sameAsWindows: "Same as Windows",
    about: "About",
    version: (version: string) => `Gallery ${version}`,
    openSourceLicenses: "Open source licenses",

    // First start
    welcome: "Welcome to Gallery",
    welcomeIntro:
      "Choose the folders that hold your photos and videos. Gallery looks through each of them with all its subfolders and shows the files where they are: none is moved, renamed or changed.",
    oneDriveNote: "Files kept only online are left out until they are on this PC.",
    files,
    inFolders: (count: number) => `in ${folders(count)}`,
    counting: "Counting…",
    chooseAnotherFolder: "Choose another folder…",
    makeFolderAlbums: "Make an album of each folder",
    makeFolderAlbumsDetail: "Every folder with photos or videos becomes an album, named after it.",
    watchTheseFolders: "Watch these folders",
    watchTheseFoldersDetail: "New photos, videos and folders show up by themselves.",
    start: "Start",
    startSummary: (folderCount: number, fileCount: number) => `${folders(folderCount)} · about ${files(fileCount)}`,
    chooseAtLeastOne: "Choose at least one folder.",
    dataNote: (directory: string) =>
      `Gallery keeps its library and thumbnails in ${directory}. Indexing runs in the background: browse while it works.`,

    // From phone
    fromPhone: "From phone",
    receivingState: { on: "Receiving", off: "Off", failed: "Could not start" } satisfies Record<ReceiveState, string>,
    receive: "Receive",
    receiveSwitch: "Receive photos and videos from the phone",
    connectPhone: "Connect your phone",
    connectPhoneNote: "One network for both, then a scan: no address to type.",
    stepNetwork: "Put the PC and the phone on one network",
    stepNetworkDetail:
      "Connect this PC to the phone’s hotspot, or both to the same Wi-Fi. Gallery finds the PC’s address by itself.",
    networkKinds: { wifi: "Wi-Fi", ethernet: "Ethernet", other: "Network" } satisfies Record<NetworkKind, string>,
    publicNetwork: "Windows treats it as public",
    guestNetworkHint: "A guest network keeps its devices apart: use the main Wi-Fi.",
    noNetwork: "This PC is on no network a phone can reach. Connect it to the phone’s hotspot or to a Wi-Fi.",
    otherNetwork: "Other network",
    networkForPhone: "Network for the phone",
    stepScan: "Scan this code with the phone’s camera",
    stepScanDetail: "It opens Gallery’s page in the phone’s browser. No app to install.",
    noCamera: "No camera? In the phone’s browser:",
    passwordOnce: "The phone asks for the password once.",
    qrCodeLabel: "Code that opens Gallery’s page on the phone",
    receivingIsOff: "Receiving is off",
    turnItOn: "Turn it on",
    stepChoose: "Choose photos and videos on the phone",
    stepChooseDetail:
      "They arrive as they are, full size, in the folder on the right: in the timeline, and in the folder’s album.",
    safetyNote:
      "While Receive is on, a phone on this network can send photos and videos here, and nothing else: it sees nothing on this PC, and no file here is ever overwritten. On a Wi-Fi shared with others, a password in Settings keeps their phones out.",
    safetyNotePassword:
      "While Receive is on, a phone that knows the password can send photos and videos here, and nothing else: it sees nothing on this PC, and no file here is ever overwritten.",
    firewallNote:
      "The first time on a network, Windows asks whether Gallery may receive on it: choose Allow. Windows counts a phone’s hotspot as a public network, so allow public networks too.",
    received: "Received",
    receivedNote: "The upload folder is a library folder of its own.",
    receivedThisWeek: (count: number) => (count === 0 ? "Nothing received yet" : `${items(count)} received this week`),
    changeFolder: "Change…",
    devices: { iPhone: "iPhone", iPad: "iPad", android: "Android phone", other: "A phone" } satisfies Record<DeviceKind, string>,
    sendingOf: (done: number, total: number) => `sending ${n(done)} of ${n(total)}`,
    bytesOf: (done: string, total: string) => `${done} of ${total}`,
    timeLeft: (seconds: number) => {
      const minutes = Math.round(seconds / 60);
      return seconds < 60 ? "less than a minute left" : one(minutes) ? "about 1 minute left" : `about ${n(minutes)} minutes left`;
    },
    receivedFile: "Received",
    alreadyThere: "Already on this PC",
    nothingReceived: "What the phone sends shows up here as it arrives.",
    showInTimeline: "Show in the timeline",
    trayNote:
      "Gallery keeps receiving while its window is closed: it waits in the notification area, and the Start menu brings its window back.",
    receiveFailures: {
      portInUse: (port: number) =>
        `Another program, or a second Gallery, uses port ${port}. Close it, then turn Receive on again.`,
      folder: "The upload folder cannot be made or written to. Choose another one.",
      other: "Receiving could not start. Turn it on again.",
    },
    receiveAtStart: "Receive from the phone at start",
    receiveAtStartDetail: "Otherwise turn receiving on on the page From phone.",
    askPassword: "Ask for a password",
    askPasswordDetail: "The phone asks for it once, before it sends. Use it on a Wi-Fi you share with others.",
    password: "Password",
    newPassword: "New password",
    passwordSet: "A password is set. Type a new one to change it.",
    showPassword: "Show",
    hidePassword: "Hide",
    savePassword: "Save",
    passwordSaved: "Phones now give this password once.",
    passwordRemoved: "Phones now send without a password.",
    windowCard: "Window",
    windowNote: "When Gallery runs, and what it does when you close its window.",
    stayInTray: "Stay in the notification area",
    stayInTrayDetail: "Closed, Gallery goes on receiving and watching the folders. Quit it from its icon.",
    closeHintTitle: "Gallery stays in the notification area",
    closeHintDetail:
      "It goes on receiving from your phone and watching your folders. Its icon and the Start menu bring the window back; Quit Gallery, on its icon, ends it.",
    closeHintOk: "OK",
    startWithWindows: "Start with Windows",
    startWithWindowsDetail:
      "At sign-in, Gallery starts in the notification area without its window and keeps the folders up to date. Windows lists it under Settings > Apps > Startup.",
    closeHintStartWithWindows: "Also start Gallery with Windows",
    quitGallery: "Quit Gallery",
  };
}

export type Dictionary = ReturnType<typeof makeEn>;
