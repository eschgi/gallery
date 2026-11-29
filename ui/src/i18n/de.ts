// Die Wörter der Oberfläche auf Deutsch, getypt durch en.ts. Gallery siezt, wie Windows.

import type { Dictionary } from "./en";
import type { Formatter } from "./format";
import type { ItemKind } from "../api/types";

function thing(kind: ItemKind): string {
  return kind === "video" ? "Video" : "Foto";
}

export function makeDe(f: Formatter): Dictionary {
  const n = f.number;
  const one = (count: number) => f.plural(count) === "one";
  const items = (count: number) => (one(count) ? `${n(count)} Element` : `${n(count)} Elemente`);
  const itemsDative = (count: number) => (one(count) ? `${n(count)} Element` : `${n(count)} Elementen`);
  const folders = (count: number) => `${n(count)} Ordner`;
  const foldersDative = (count: number) => (one(count) ? `${n(count)} Ordner` : `${n(count)} Ordnern`);
  const files = (count: number) => (one(count) ? `${n(count)} Datei` : `${n(count)} Dateien`);
  const albums = (count: number) => (one(count) ? `${n(count)} Album` : `${n(count)} Alben`);

  return {
    loadFailed: "Gallery konnte seine Bibliothek nicht öffnen.",
    tryAgain: "Erneut versuchen",
    errors: {
      notFound: "Es ist nicht mehr vorhanden.",
      invalid: "Das geht nicht.",
      database: "Die Bibliothek konnte nicht gelesen oder gespeichert werden.",
      io: "Eine Datei oder ein Ordner konnte nicht gelesen oder geschrieben werden.",
      decode: "Die Datei konnte nicht gelesen werden.",
      other: "Etwas ist schiefgegangen.",
    },

    searchAlbums: "Alben suchen",
    searchShortcut: "Strg K",
    clearSearch: "Suche löschen",
    albumsFound: "Gefundene Alben",
    noAlbumMatches: (query) => `Kein Album passt zu „${query}“`,
    showAllInAlbums: (count) => `Alle ${n(count)} unter Alben zeigen`,
    openAlbums: "Alben öffnen",
    timeline: "Zeitachse",
    albums: "Alben",
    recentAlbums: "Letzte Alben",
    newAlbum: "Neues Album",
    settings: "Einstellungen",
    folder: "Ordner",

    upToDate: "Aktuell",
    indexing: "Indizierung",
    makingThumbnails: "Miniaturen werden erstellt",
    paused: "Angehalten",
    itemsOf: (done, total) => `${n(done)} von ${itemsDative(total)}`,
    thumbnailsOf: (done, total) =>
      one(total) ? `${n(done)} von ${n(total)} Miniatur` : `${n(done)} von ${n(total)} Miniaturen`,
    itemsFound: (count) => `${items(count)} gefunden`,
    lookingIn: (path) => `Wird durchsucht: ${path}`,
    readingFolder: (path) => `Wird gelesen: ${path}`,
    pausedByUser: "Angehalten, bis Sie fortsetzen",
    pausedOnBattery: "Wartet, bis der PC ans Stromnetz angeschlossen ist",
    libraryItems: (itemCount, folderCount) => `${items(itemCount)} in ${foldersDative(folderCount)}`,
    watching: "Achtet auf neue Dateien",
    pauseIndexing: "Indizierung anhalten",
    resumeIndexing: "Indizierung fortsetzen",

    items,
    show: "Anzeigen",
    showAll: "Alle",
    showPhotos: "Fotos",
    showVideos: "Videos",
    sortBy: "Sortieren nach",
    sortFields: {
      taken: "Aufnahmedatum",
      modified: "Änderungsdatum",
      added: "Hinzugefügt am",
      name: "Name",
      size: "Dateigröße",
    },
    sortDetails: {
      taken: "Aus den eigenen Daten des Fotos oder Videos",
      modified: "Wann die Datei zuletzt geändert wurde",
      added: "Wann Gallery sie zuerst gefunden hat",
      name: "Der Dateiname",
      size: "Wie groß die Datei ist",
    },
    order: "Reihenfolge",
    orders: {
      newest: "Neueste zuerst",
      oldest: "Älteste zuerst",
      az: "A bis Z",
      za: "Z bis A",
      largest: "Größte zuerst",
      smallest: "Kleinste zuerst",
    },
    sortNote: "Die Daten gliedern die Zeitachse in Tage. Name und Größe zeigen ein einziges Raster.",
    sortLabel: (field, order) => `Sortierung: ${field}, ${order}`,
    thumbnailSize: "Miniaturgröße",

    clearSelection: "Auswahl aufheben",
    selected: (count) => `${n(count)} ausgewählt`,
    fromDay: (day) => `vom ${day}`,
    fromDays: (count) => (one(count) ? `aus ${n(count)} Tag` : `aus ${n(count)} Tagen`),
    addToAlbum: "Zum Album hinzufügen",
    copyTo: "Kopieren nach…",
    moveTo: "Verschieben nach…",
    showInExplorer: "Im Explorer anzeigen",
    moveToRecycleBin: "In den Papierkorb verschieben",
    removeFromAlbum: "Aus dem Album entfernen",

    addItemsTo: (count) => `${items(count)} hinzufügen zu`,
    findOrName: "Album suchen oder anlegen",
    newAlbumNamed: (name) => `Neues Album „${name}“`,
    madeWith: (count) => (one(count) ? "Mit diesem Element" : `Mit diesen ${n(count)} Elementen`),
    noneOfYours: (query) => `Keines Ihrer Alben passt zu „${query}“`,
    untitledAlbum: "Unbenanntes Album",
    noAlbumsYet: "Sie haben noch keine eigenen Alben.",
    folderHint: "Alben aus Ordnern folgen ihrem Ordner: Mit „Kopieren nach…“ und „Verschieben nach…“ kommen Elemente hinein.",

    added: (count, album) => `${items(count)} zu „${album}“ hinzugefügt`,
    openAlbum: "Album öffnen",
    dismiss: "Ausblenden",
    copied: (count, destination) => `${items(count)} nach ${destination} kopiert`,
    copyFailed: (count) =>
      one(count) ? `${n(count)} konnte nicht kopiert werden` : `${n(count)} konnten nicht kopiert werden`,
    moved: (count, destination) => `${items(count)} nach ${destination} verschoben`,
    moveFailed: (count) =>
      one(count) ? `${n(count)} konnte nicht verschoben werden` : `${n(count)} konnten nicht verschoben werden`,
    movedAlreadyThere: (count) => (one(count) ? `${n(count)} war schon dort` : `${n(count)} waren schon dort`),
    alreadyIn: (destination) => `Schon in ${destination}`,
    movedOutside: (count) =>
      one(count)
        ? "Der Ordner gehört nicht zur Bibliothek, darum zeigt Gallery es nicht mehr."
        : "Der Ordner gehört nicht zur Bibliothek, darum zeigt Gallery sie nicht mehr.",
    recycled: (count) => `${items(count)} in den Papierkorb verschoben`,
    removedFrom: (count, album) => `${items(count)} aus „${album}“ entfernt`,
    pathCopied: "Pfad kopiert",
    thumbnailsCleared: "Die Miniaturen werden im Hintergrund neu erstellt.",
    albumDeleted: (name) => `Album „${name}“ gelöscht`,
    recycleQuestion: (count) =>
      one(count) ? "Dieses Element in den Papierkorb verschieben?" : `${n(count)} Elemente in den Papierkorb verschieben?`,
    recycleDetail: (count) =>
      one(count)
        ? "Sie können es aus dem Papierkorb wiederherstellen."
        : "Sie können sie aus dem Papierkorb wiederherstellen.",
    cancel: "Abbrechen",

    dayCount: (count, selectedCount) =>
      selectedCount > 0 ? `${items(count)} · ${n(selectedCount)} ausgewählt` : items(count),
    selectDay: (count, day) =>
      one(count) ? `Das Element vom ${day} auswählen` : `Alle ${n(count)} Elemente vom ${day} auswählen`,
    deselectDay: (count, day) =>
      one(count) ? `Das Element vom ${day} abwählen` : `Alle ${n(count)} Elemente vom ${day} abwählen`,
    itemLabel: (kind, day, time) => (day ? `${thing(kind)} vom ${day}, ${time} Uhr` : `${thing(kind)}, ${time} Uhr`),
    selectItem: (kind, time) => `${thing(kind)} von ${time} Uhr auswählen`,
    deselectItem: (kind, time) => `${thing(kind)} von ${time} Uhr abwählen`,
    emptyLibraryTitle: "Noch keine Fotos oder Videos",
    emptyLibraryText:
      "Fügen Sie einen Ordner hinzu, und Gallery zeigt die Fotos und Videos darin und in allen seinen Unterordnern.",
    emptyIndexingText: "Die ersten Fotos und Videos erscheinen hier, sobald sie gelesen sind.",
    nothingToShow: { photos: "Hier sind keine Fotos", videos: "Hier sind keine Videos" },
    years: "Jahre",

    backToTimeline: "Zurück zur Zeitachse",
    backToAlbum: (name) => `Zurück zu „${name}“`,
    positionOf: (position, count) => `${n(position)} von ${n(count)}`,
    previous: "Vorheriges",
    next: "Nächstes",
    details: "Details",
    hideDetails: "Details ausblenden",
    openInDefaultApp: "In der Standard-App öffnen",
    play: "Wiedergabe",
    pause: "Pause",
    mute: "Ton aus",
    unmute: "Ton an",
    fullScreen: "Vollbild",
    exitFullScreen: "Vollbild beenden",
    position: "Position",
    cannotPlay: "Dieses Video kann hier nicht abgespielt werden.",

    // Die Diashow
    slideshow: "Diashow",
    endSlideshow: "Diashow beenden",
    timePerPhoto: "Zeit pro Foto",
    shuffle: "Zufällige Reihenfolge",
    taken: "Aufnahme",
    camera: "Kamera",
    file: "Datei",
    location: "Ort",
    modified: "Geändert",
    addedOn: "Hinzugefügt",
    takenSource: {
      exifOriginal: "Aus dem EXIF-Datum des Fotos",
      exifDigitized: "Aus dem EXIF-Digitalisierungsdatum des Fotos",
      quickTimeCreationDate: "Aus dem QuickTime-Erstellungsdatum des Videos",
      quickTimeMovieHeader: "Aus dem QuickTime-Header des Videos",
      fileName: "Aus dem Dateinamen",
      fileModified: "Aus dem Änderungsdatum der Datei",
    },
    aboveSeaLevel: (height) => `${height} über dem Meer`,
    belowSeaLevel: (depth) => `${depth} unter dem Meer`,
    openInMap: "In einer Karte öffnen",
    copyPath: "Pfad kopieren",
    add: "Hinzufügen",
    compass: { north: "N", south: "S", east: "O", west: "W" },
    detailsFailed: "Die Details konnten nicht gelesen werden.",
    megapixels: (value) => `${value} MP`,

    albumCount: albums,
    albumsMatch: (count, query) =>
      one(count) ? `${n(count)} Album passt zu „${query}“` : `${n(count)} Alben passen zu „${query}“`,
    allAlbums: "Alle",
    myAlbums: "Meine Alben",
    fromFolders: "Aus Ordnern",
    albumSort: { newest: "Neueste zuerst", oldest: "Älteste zuerst", name: "Name" },
    showAllAlbums: (count) => `Alle ${n(count)} zeigen`,
    fromFoldersNote:
      "Von selbst gefunden: eines für jeden Ordner mit Fotos oder Videos, nach ihm benannt. Jedes ändert sich mit seinem Ordner.",
    moreFor: (name) => `Mehr zu „${name}“`,
    rename: "Umbenennen",
    deleteAlbum: "Album löschen",
    hideAlbum: "Album ausblenden",
    showAlbumAgain: "Wieder anzeigen",
    showHidden: (count) =>
      one(count) ? `${n(count)} ausgeblendetes Album zeigen` : `${n(count)} ausgeblendete Alben zeigen`,
    hideHidden: "Ausgeblendete Alben verbergen",
    hidden: "Ausgeblendet",
    searchHelp: "Die Suche findet Alben über ihren Namen, ihren Ordner und ihre Daten.",
    noOwnAlbumsTitle: "Noch keine eigenen Alben",
    noOwnAlbumsText: "Wählen Sie in der Zeitachse Fotos und Videos aus und dann „Zum Album hinzufügen“.",
    folderAlbumsOff: "Alben aus Ordnern sind in den Einstellungen ausgeschaltet.",
    noFolderAlbums: "Noch kein Ordner mit Fotos oder Videos.",
    albumMeta: (count, span) => (span ? `${items(count)} · ${span}` : items(count)),
    emptyAlbumTitle: "Dieses Album ist leer",
    emptyAlbumText: "Wählen Sie in der Zeitachse Fotos und Videos aus und dann „Zum Album hinzufügen“.",
    emptyFolderAlbumText: "Der Ordner enthält zurzeit keine Fotos oder Videos.",
    albumName: "Name",
    create: "Erstellen",
    renameAlbum: "Album umbenennen",
    save: "Speichern",
    deleteAlbumQuestion: (name) => `Album „${name}“ löschen?`,
    deleteAlbumDetail: "Die Fotos und Videos bleiben, wo sie sind: Nur das Album wird gelöscht.",

    library: "Bibliothek",
    libraryNote: "Die Ordner, die Gallery zeigt, jeweils mit allen Unterordnern.",
    itemsInFolders: (itemCount, folderCount) => `${items(itemCount)} in ${foldersDative(folderCount)}`,
    folderIndexing: (fraction) => (fraction === null ? "Indizierung" : `Indizierung · ${f.percent(fraction)}`),
    folderMissing: "Nicht gefunden",
    readAgain: (path) => `${path} erneut lesen`,
    removeFolder: (path) => `${path} aus der Bibliothek entfernen`,
    removeFolderQuestion: (path) => `${path} aus der Bibliothek entfernen?`,
    removeFolderDetail: "Die Fotos und Videos darin bleiben, wo sie sind; Gallery zeigt sie nicht mehr.",
    remove: "Entfernen",
    addFolder: "Ordner hinzufügen",
    noLibraryFolders: "Noch keine Ordner.",
    folderAlbumsSetting: "Alben aus Ordnern",
    folderAlbumsDetail: "Jeder Ordner mit Fotos oder Videos ist ein eigenes Album mit seinem Namen.",
    watchFolders: "Ordner überwachen",
    watchFoldersDetail: "Neue, geänderte und gelöschte Dateien und Ordner erscheinen von selbst.",
    pauseOnBattery: "Im Akkubetrieb pausieren",
    pauseOnBatteryDetail: "Die Indizierung wartet, bis der PC ans Stromnetz angeschlossen ist.",
    thumbnails: "Miniaturen",
    thumbnailsNote: "Im Hintergrund erstellt, die neuesten zuerst, und in einer Datei gespeichert.",
    forItems: (count) => `für ${items(count)}`,
    openTheFolder: "Ordner öffnen",
    makeThemAgain: "Neu erstellen",
    appearance: "Darstellung",
    appearanceNote: "Ein Design und eine Akzentfarbe. Fotos und Videos öffnen sich immer auf Schwarz.",
    theme: "Design",
    accent: "Akzentfarbe",
    themes: {
      system: "Wie Windows",
      graphite: "Graphit",
      onyx: "Onyx",
      charcoal: "Anthrazit",
      midnight: "Mitternacht",
      light: "Papier",
    },
    accents: {
      blue: "Blau",
      violet: "Violett",
      teal: "Petrol",
      lime: "Limette",
      amber: "Bernstein",
      rose: "Rosé",
    },
    language: "Sprache",
    languageNote: "Die Wörter der App. Datum und Zahlen folgen dem Regionalformat von Windows.",
    sameAsWindows: "Wie Windows",
    about: "Info",
    version: (version) => `Gallery ${version}`,
    openSourceLicenses: "Open-Source-Lizenzen",

    welcome: "Willkommen bei Gallery",
    welcomeIntro:
      "Wählen Sie die Ordner, in denen Ihre Fotos und Videos liegen. Gallery durchsucht jeden davon mit allen Unterordnern und zeigt die Dateien dort, wo sie sind: Keine wird verschoben, umbenannt oder verändert.",
    oneDriveNote: "Dateien, die nur online gespeichert sind, bleiben außen vor, bis sie auf diesem PC sind.",
    files,
    inFolders: (count) => `in ${foldersDative(count)}`,
    counting: "Wird gezählt…",
    chooseAnotherFolder: "Weiteren Ordner auswählen…",
    makeFolderAlbums: "Aus jedem Ordner ein Album machen",
    makeFolderAlbumsDetail: "Jeder Ordner mit Fotos oder Videos wird ein Album mit seinem Namen.",
    watchTheseFolders: "Diese Ordner überwachen",
    watchTheseFoldersDetail: "Neue Fotos, Videos und Ordner erscheinen von selbst.",
    start: "Starten",
    startSummary: (folderCount, fileCount) => `${folders(folderCount)} · etwa ${files(fileCount)}`,
    chooseAtLeastOne: "Wählen Sie mindestens einen Ordner.",
    dataNote: (directory) =>
      `Gallery speichert Bibliothek und Miniaturen in ${directory}. Die Indizierung läuft im Hintergrund: Sie können währenddessen schon stöbern.`,

    // Vom Handy
    fromPhone: "Vom Handy",
    receivingState: { on: "Empfängt", off: "Aus", failed: "Konnte nicht starten" },
    receive: "Empfangen",
    receiveSwitch: "Fotos und Videos vom Handy empfangen",
    connectPhone: "Handy verbinden",
    connectPhoneNote: "Ein Netzwerk für beide, dann ein Scan: keine Adresse zum Eintippen.",
    stepNetwork: "PC und Handy ins selbe Netzwerk bringen",
    stepNetworkDetail:
      "Verbinden Sie diesen PC mit dem Hotspot des Handys oder beide mit demselben WLAN. Gallery findet die Adresse des PCs selbst.",
    networkKinds: { wifi: "WLAN", ethernet: "Ethernet", other: "Netzwerk" },
    publicNetwork: "Windows behandelt es als öffentlich",
    guestNetworkHint: "Ein Gastnetzwerk hält seine Geräte voneinander getrennt: Nutzen Sie das Haupt-WLAN.",
    noNetwork:
      "Dieser PC ist in keinem Netzwerk, das ein Handy erreicht. Verbinden Sie ihn mit dem Hotspot des Handys oder mit einem WLAN.",
    otherNetwork: "Anderes Netzwerk",
    networkForPhone: "Netzwerk für das Handy",
    stepScan: "Diesen Code mit der Kamera des Handys scannen",
    stepScanDetail: "Er öffnet die Seite von Gallery im Browser des Handys. Keine App nötig.",
    noCamera: "Keine Kamera? Im Browser des Handys:",
    passwordOnce: "Das Handy fragt einmal nach dem Passwort.",
    qrCodeLabel: "Code, der die Seite von Gallery auf dem Handy öffnet",
    receivingIsOff: "Der Empfang ist aus",
    turnItOn: "Einschalten",
    stepChoose: "Fotos und Videos auf dem Handy auswählen",
    stepChooseDetail:
      "Sie kommen unverändert und in voller Größe im Ordner rechts an: in der Zeitachse und im Album des Ordners.",
    safetyNote:
      "Solange der Empfang an ist, kann ein Handy in diesem Netzwerk Fotos und Videos hierher senden, sonst nichts: Es sieht nichts auf diesem PC, und keine Datei hier wird je überschrieben. In einem WLAN, das Sie mit anderen teilen, hält ein Passwort in den Einstellungen deren Handys fern.",
    safetyNotePassword:
      "Solange der Empfang an ist, kann ein Handy, das das Passwort kennt, Fotos und Videos hierher senden, sonst nichts: Es sieht nichts auf diesem PC, und keine Datei hier wird je überschrieben.",
    firewallNote:
      "Beim ersten Mal in einem Netzwerk fragt Windows, ob Gallery darin empfangen darf: Wählen Sie Zulassen. Windows zählt den Hotspot eines Handys als öffentliches Netzwerk, lassen Sie also auch öffentliche Netzwerke zu.",
    received: "Empfangen",
    receivedNote: "Der Ordner für Empfangenes ist ein eigener Ordner der Bibliothek.",
    receivedThisWeek: (count) => (count === 0 ? "Noch nichts empfangen" : `${items(count)} diese Woche empfangen`),
    changeFolder: "Ändern…",
    devices: { iPhone: "iPhone", iPad: "iPad", android: "Android-Handy", other: "Ein Handy" },
    sendingOf: (done, total) => `sendet ${n(done)} von ${n(total)}`,
    bytesOf: (done, total) => `${done} von ${total}`,
    timeLeft: (seconds) => {
      const minutes = Math.round(seconds / 60);
      return seconds < 60 ? "noch weniger als eine Minute" : one(minutes) ? "noch etwa 1 Minute" : `noch etwa ${n(minutes)} Minuten`;
    },
    receivedFile: "Empfangen",
    alreadyThere: "Schon auf diesem PC",
    nothingReceived: "Was das Handy sendet, erscheint hier, sobald es ankommt.",
    showInTimeline: "In der Zeitachse zeigen",
    trayNote:
      "Gallery empfängt weiter, wenn sein Fenster geschlossen ist: Es wartet im Infobereich, und das Startmenü holt sein Fenster zurück.",
    receiveFailures: {
      portInUse: (port) =>
        `Ein anderes Programm oder ein zweites Gallery nutzt Port ${port}. Schließen Sie es und schalten Sie den Empfang wieder ein.`,
      folder: "Der Ordner für Empfangenes kann nicht angelegt oder beschrieben werden. Wählen Sie einen anderen.",
      other: "Der Empfang konnte nicht starten. Schalten Sie ihn wieder ein.",
    },
    receiveAtStart: "Beim Start vom Handy empfangen",
    receiveAtStartDetail: "Sonst schalten Sie den Empfang auf der Seite Vom Handy ein.",
    askPassword: "Nach einem Passwort fragen",
    askPasswordDetail: "Das Handy fragt einmal danach, bevor es sendet. Sinnvoll in einem WLAN, das Sie mit anderen teilen.",
    password: "Passwort",
    newPassword: "Neues Passwort",
    passwordSet: "Ein Passwort ist gesetzt. Geben Sie ein neues ein, um es zu ändern.",
    showPassword: "Anzeigen",
    hidePassword: "Verbergen",
    savePassword: "Speichern",
    passwordSaved: "Handys geben dieses Passwort jetzt einmal ein.",
    passwordRemoved: "Handys senden jetzt ohne Passwort.",
    windowCard: "Fenster",
    windowNote: "Wann Gallery läuft und was es tut, wenn Sie sein Fenster schließen.",
    stayInTray: "Im Infobereich bleiben",
    stayInTrayDetail: "Geschlossen empfängt Gallery weiter und überwacht die Ordner. Beenden Sie es über sein Symbol.",
    closeHintTitle: "Gallery bleibt im Infobereich",
    closeHintDetail:
      "Es empfängt weiter von Ihrem Handy und überwacht Ihre Ordner. Sein Symbol und das Startmenü holen das Fenster zurück; Gallery beenden, über sein Symbol, beendet es.",
    closeHintOk: "OK",
    startWithWindows: "Mit Windows starten",
    startWithWindowsDetail:
      "Beim Anmelden startet Gallery ohne Fenster im Infobereich und hält die Ordner auf dem neuesten Stand. Windows führt es unter Einstellungen > Apps > Autostart.",
    closeHintStartWithWindows: "Gallery auch mit Windows starten",
    quitGallery: "Gallery beenden",
  };
}
