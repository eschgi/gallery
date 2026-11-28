// The UI's words in English: the source the German and Italian dictionaries are typed by. A string that holds a number
// is a function that picks its plural through Intl.PluralRules (Formatter.plural); a day reaches a function as a
// sentence writes it (Formatter.day).

import type { ErrorCode, ItemKind, TakenSource } from "../api/types";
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
    sortNote: "The dates group the timeline into days. Name and size show one grid.",
    sortLabel: (field: string, order: string) => `Sort: ${field}, ${order}`,
    thumbnailSize: "Thumbnail size",

    // A selection
    clearSelection: "Clear the selection",
    selected: (count: number) => `${n(count)} selected`,
    fromDay: (day: string) => `from ${day}`,
    fromDays: (count: number) => (one(count) ? `from ${n(count)} day` : `from ${n(count)} days`),
    addToAlbum: "Add to album",
    copyTo: "Copy to…",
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
    folderHint: "Albums from folders follow their folder: Copy to… puts items into one.",

    // Confirmations
    added: (count: number, album: string) => `Added ${items(count)} to ${album}`,
    openAlbum: "Open album",
    dismiss: "Dismiss",
    copied: (count: number, destination: string) => `Copied ${items(count)} to ${destination}`,
    copyFailed: (count: number) => `${n(count)} could not be copied`,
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

    // Days and items
    dayCount: (count: number, selectedCount: number) =>
      selectedCount > 0 ? `${items(count)} · ${n(selectedCount)} selected` : items(count),
    selectDay: (count: number, day: string) =>
      one(count) ? `Select the item of ${day}` : `Select all ${n(count)} items of ${day}`,
    deselectDay: (count: number, day: string) =>
      one(count) ? `Deselect the item of ${day}` : `Deselect all ${n(count)} items of ${day}`,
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

    // The slideshow
    slideshow: "Slideshow",
    endSlideshow: "End the slideshow",
    timePerPhoto: "Time per photo",
    shuffle: "Shuffle",
    taken: "Taken",
    camera: "Camera",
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
  };
}

export type Dictionary = ReturnType<typeof makeEn>;
