// Le parole dell'interfaccia in italiano, tipizzate da en.ts. Gallery dà del tu, come Windows.

import type { Dictionary } from "./en";
import type { Formatter } from "./format";
import type { ItemKind } from "../api/types";

export function makeIt(f: Formatter): Dictionary {
  const n = f.number;
  /** Italian has a third form for whole millions: 1.000.000 di elementi. */
  const pick = (count: number, one: string, other: string, many = other) => {
    const rule = f.plural(count);
    return rule === "one" ? one : rule === "many" ? many : other;
  };
  const one = (count: number) => f.plural(count) === "one";
  const items = (count: number) =>
    pick(count, `${n(count)} elemento`, `${n(count)} elementi`, `${n(count)} di elementi`);
  const folders = (count: number) => pick(count, `${n(count)} cartella`, `${n(count)} cartelle`, `${n(count)} di cartelle`);
  const files = (count: number) => pick(count, `${n(count)} file`, `${n(count)} file`, `${n(count)} di file`);
  const albums = (count: number) => pick(count, `${n(count)} album`, `${n(count)} album`, `${n(count)} di album`);

  return {
    loadFailed: "Impossibile aprire la raccolta.",
    tryAgain: "Riprova",
    errors: {
      notFound: "Non c’è più.",
      invalid: "Non si può fare.",
      database: "Impossibile leggere o salvare la raccolta.",
      io: "Impossibile leggere o scrivere un file o una cartella.",
      decode: "Impossibile leggere il file.",
      other: "Qualcosa è andato storto.",
    },

    searchAlbums: "Cerca album",
    searchShortcut: "Ctrl K",
    clearSearch: "Cancella la ricerca",
    albumsFound: "Album trovati",
    noAlbumMatches: (query) => `Nessun album corrisponde a “${query}”`,
    showAllInAlbums: (count) => `Mostra tutti in Album (${n(count)})`,
    openAlbums: "Apri Album",
    timeline: "Cronologia",
    albums: "Album",
    recentAlbums: "Album recenti",
    newAlbum: "Nuovo album",
    settings: "Impostazioni",
    folder: "Cartella",

    upToDate: "Aggiornata",
    indexing: "Indicizzazione",
    makingThumbnails: "Creazione delle miniature",
    paused: "In pausa",
    itemsOf: (done, total) => `${n(done)} di ${items(total)}`,
    thumbnailsOf: (done, total) => pick(total, `${n(done)} di ${n(total)} miniatura`, `${n(done)} di ${n(total)} miniature`),
    itemsFound: (count) =>
      pick(count, `${n(count)} elemento trovato`, `${n(count)} elementi trovati`, `${n(count)} di elementi trovati`),
    lookingIn: (path) => `Ricerca in: ${path}`,
    readingFolder: (path) => `In lettura: ${path}`,
    pausedByUser: "In pausa finché non riprendi",
    pausedOnBattery: "Attende che il PC sia collegato alla corrente",
    libraryItems: (itemCount, folderCount) => `${items(itemCount)} in ${folders(folderCount)}`,
    watching: "Controlla i nuovi file",
    pauseIndexing: "Sospendi l’indicizzazione",
    resumeIndexing: "Riprendi l’indicizzazione",

    items,
    show: "Mostra",
    showAll: "Tutti",
    showPhotos: "Foto",
    showVideos: "Video",
    sortBy: "Ordina per",
    sortFields: {
      taken: "Data acquisizione",
      modified: "Ultima modifica",
      added: "Data di aggiunta",
      name: "Nome",
      size: "Dimensione file",
    },
    sortDetails: {
      taken: "Dai dati della foto o del video",
      modified: "Quando il file è cambiato l’ultima volta",
      added: "Quando Gallery l’ha trovato la prima volta",
      name: "Il nome del file",
      size: "Quanto è grande il file",
    },
    order: "Ordine",
    orders: {
      newest: "Più recenti prima",
      oldest: "Meno recenti prima",
      az: "Dalla A alla Z",
      za: "Dalla Z alla A",
      largest: "Più grandi prima",
      smallest: "Più piccoli prima",
    },
    sortNote: "Le date dividono la cronologia in giorni. Nome e dimensione mostrano un’unica griglia.",
    sortLabel: (field, order) => `Ordine: ${field}, ${order}`,
    thumbnailSize: "Dimensione delle miniature",

    clearSelection: "Annulla la selezione",
    selected: (count) => pick(count, `${n(count)} selezionato`, `${n(count)} selezionati`),
    fromDay: (day) => `di ${day}`,
    fromDays: (count) => pick(count, `da ${n(count)} giorno`, `da ${n(count)} giorni`, `da ${n(count)} di giorni`),
    addToAlbum: "Aggiungi all’album",
    copyTo: "Copia in…",
    moveTo: "Sposta in…",
    showInExplorer: "Mostra in Esplora file",
    moveToRecycleBin: "Sposta nel Cestino",
    removeFromAlbum: "Rimuovi dall’album",

    addItemsTo: (count) => `Aggiungi ${items(count)} a`,
    findOrName: "Cerca o crea un album",
    newAlbumNamed: (name) => `Nuovo album “${name}”`,
    madeWith: (count) => (one(count) ? "Con questo elemento" : `Con questi ${items(count)}`),
    noneOfYours: (query) => `Nessuno dei tuoi album corrisponde a “${query}”`,
    untitledAlbum: "Album senza nome",
    noAlbumsYet: "Non hai ancora album tuoi.",
    folderHint: "Gli album dalle cartelle seguono la loro cartella: con “Copia in…” e “Sposta in…” vi si aggiungono elementi.",

    added: (count, album) =>
      pick(count, `${items(count)} aggiunto a “${album}”`, `${items(count)} aggiunti a “${album}”`),
    openAlbum: "Apri album",
    dismiss: "Chiudi",
    copied: (count, destination) =>
      pick(count, `${items(count)} copiato in ${destination}`, `${items(count)} copiati in ${destination}`),
    copyFailed: (count) =>
      pick(count, `${n(count)} non è stato copiato`, `${n(count)} non sono stati copiati`),
    moved: (count, destination) =>
      pick(count, `${items(count)} spostato in ${destination}`, `${items(count)} spostati in ${destination}`),
    moveFailed: (count) =>
      pick(count, `${n(count)} non è stato spostato`, `${n(count)} non sono stati spostati`),
    movedAlreadyThere: (count) => pick(count, `${n(count)} era già lì`, `${n(count)} erano già lì`),
    alreadyIn: (destination) => `Già in ${destination}`,
    movedOutside: (count) =>
      one(count)
        ? "La cartella non fa parte della raccolta, quindi Gallery non lo mostra più."
        : "La cartella non fa parte della raccolta, quindi Gallery non li mostra più.",
    recycled: (count) =>
      pick(count, `${items(count)} spostato nel Cestino`, `${items(count)} spostati nel Cestino`),
    removedFrom: (count, album) =>
      pick(count, `${items(count)} rimosso da “${album}”`, `${items(count)} rimossi da “${album}”`),
    pathCopied: "Percorso copiato",
    thumbnailsCleared: "Le miniature vengono ricreate in background.",
    albumDeleted: (name) => `Album “${name}” eliminato`,
    recycleQuestion: (count) =>
      one(count) ? "Spostare questo elemento nel Cestino?" : `Spostare ${items(count)} nel Cestino?`,
    recycleDetail: (count) => (one(count) ? "Puoi ripristinarlo dal Cestino." : "Puoi ripristinarli dal Cestino."),
    cancel: "Annulla",

    dayCount: (count, selectedCount) =>
      selectedCount > 0
        ? `${items(count)} · ${pick(selectedCount, `${n(selectedCount)} selezionato`, `${n(selectedCount)} selezionati`)}`
        : items(count),
    selectDay: (count, day) => (one(count) ? `Seleziona l’elemento di ${day}` : `Seleziona tutti gli elementi di ${day}`),
    deselectDay: (count, day) =>
      one(count) ? `Deseleziona l’elemento di ${day}` : `Deseleziona tutti gli elementi di ${day}`,
    itemLabel: (kind, day, time) =>
      day ? `${kind === "video" ? "Video" : "Foto"} di ${day}, ore ${time}` : `${kind === "video" ? "Video" : "Foto"}, ore ${time}`,
    selectItem: (kind: ItemKind, time) => `Seleziona ${kind === "video" ? "il video" : "la foto"} delle ${time}`,
    deselectItem: (kind: ItemKind, time) => `Deseleziona ${kind === "video" ? "il video" : "la foto"} delle ${time}`,
    emptyLibraryTitle: "Ancora nessuna foto o video",
    emptyLibraryText:
      "Aggiungi una cartella, e Gallery mostra le foto e i video che contiene, anche in tutte le sue sottocartelle.",
    emptyIndexingText: "Le prime foto e i primi video compaiono qui appena vengono letti.",
    nothingToShow: { photos: "Qui non ci sono foto", videos: "Qui non ci sono video" },
    years: "Anni",

    backToTimeline: "Torna alla cronologia",
    backToAlbum: (name) => `Torna a “${name}”`,
    positionOf: (position, count) => `${n(position)} di ${n(count)}`,
    previous: "Precedente",
    next: "Successivo",
    details: "Dettagli",
    hideDetails: "Nascondi i dettagli",
    openInDefaultApp: "Apri nell’app predefinita",
    play: "Riproduci",
    pause: "Pausa",
    mute: "Disattiva l’audio",
    unmute: "Attiva l’audio",
    fullScreen: "Schermo intero",
    exitFullScreen: "Esci da schermo intero",
    position: "Posizione",
    cannotPlay: "Questo video non può essere riprodotto qui.",

    // La presentazione
    slideshow: "Presentazione",
    endSlideshow: "Termina la presentazione",
    timePerPhoto: "Tempo per foto",
    shuffle: "Ordine casuale",
    taken: "Acquisizione",
    camera: "Fotocamera",
    file: "File",
    location: "Luogo",
    modified: "Modificato",
    addedOn: "Aggiunto",
    takenSource: {
      exifOriginal: "Dalla data EXIF della foto",
      exifDigitized: "Dalla data di digitalizzazione EXIF della foto",
      quickTimeCreationDate: "Dalla data di creazione QuickTime del video",
      quickTimeMovieHeader: "Dall’intestazione QuickTime del video",
      fileName: "Dal nome del file",
      fileModified: "Dalla data di ultima modifica del file",
    },
    aboveSeaLevel: (height) => `${height} sul livello del mare`,
    belowSeaLevel: (depth) => `${depth} sotto il livello del mare`,
    openInMap: "Apri in una mappa",
    copyPath: "Copia il percorso",
    add: "Aggiungi",
    compass: { north: "N", south: "S", east: "E", west: "O" },
    detailsFailed: "Impossibile leggere i dettagli.",
    megapixels: (value) => `${value} MP`,

    albumCount: albums,
    albumsMatch: (count, query) =>
      pick(count, `${albums(count)} corrisponde a “${query}”`, `${albums(count)} corrispondono a “${query}”`),
    allAlbums: "Tutti",
    myAlbums: "I miei album",
    fromFolders: "Dalle cartelle",
    albumSort: { newest: "Più recenti prima", oldest: "Meno recenti prima", name: "Nome" },
    showAllAlbums: (count) => `Mostra tutti (${n(count)})`,
    fromFoldersNote:
      "Trovati da soli: uno per ogni cartella con foto o video, con il suo nome. Ognuno cambia con la sua cartella.",
    moreFor: (name) => `Altro per “${name}”`,
    rename: "Rinomina",
    deleteAlbum: "Elimina album",
    hideAlbum: "Nascondi album",
    showAlbumAgain: "Mostra di nuovo",
    showHidden: (count) => pick(count, `Mostra ${n(count)} album nascosto`, `Mostra ${n(count)} album nascosti`),
    hideHidden: "Nascondi gli album nascosti",
    hidden: "Nascosto",
    searchHelp: "La ricerca trova gli album per nome, cartella e date.",
    noOwnAlbumsTitle: "Ancora nessun album tuo",
    noOwnAlbumsText: "Seleziona foto e video nella cronologia, poi scegli Aggiungi all’album.",
    folderAlbumsOff: "Gli album dalle cartelle sono disattivati nelle Impostazioni.",
    noFolderAlbums: "Ancora nessuna cartella con foto o video.",
    albumMeta: (count, span) => (span ? `${items(count)} · ${span}` : items(count)),
    emptyAlbumTitle: "Questo album è vuoto",
    emptyAlbumText: "Seleziona foto e video nella cronologia, poi scegli Aggiungi all’album.",
    emptyFolderAlbumText: "Ora la cartella non contiene foto né video.",
    albumName: "Nome",
    create: "Crea",
    renameAlbum: "Rinomina album",
    save: "Salva",
    deleteAlbumQuestion: (name) => `Eliminare l’album “${name}”?`,
    deleteAlbumDetail: "Foto e video restano dove sono: viene eliminato solo l’album.",

    library: "Raccolta",
    libraryNote: "Le cartelle che Gallery mostra, ognuna con tutte le sue sottocartelle.",
    itemsInFolders: (itemCount, folderCount) => `${items(itemCount)} in ${folders(folderCount)}`,
    folderIndexing: (fraction) => (fraction === null ? "Indicizzazione" : `Indicizzazione · ${f.percent(fraction)}`),
    folderMissing: "Non trovata",
    readAgain: (path) => `Rileggi ${path}`,
    removeFolder: (path) => `Rimuovi ${path} dalla raccolta`,
    removeFolderQuestion: (path) => `Rimuovere ${path} dalla raccolta?`,
    removeFolderDetail: "Le sue foto e i suoi video restano dove sono; Gallery non li mostra più.",
    remove: "Rimuovi",
    addFolder: "Aggiungi una cartella",
    noLibraryFolders: "Ancora nessuna cartella.",
    folderAlbumsSetting: "Album dalle cartelle",
    folderAlbumsDetail: "Ogni cartella con foto o video è un album a sé, con il suo nome.",
    watchFolders: "Controlla le cartelle",
    watchFoldersDetail: "File e cartelle nuovi, modificati o eliminati compaiono da soli.",
    pauseOnBattery: "Sospendi a batteria",
    pauseOnBatteryDetail: "L’indicizzazione attende che il PC sia collegato alla corrente.",
    thumbnails: "Miniature",
    thumbnailsNote: "Create in background, prima le più recenti, e conservate in un unico file.",
    forItems: (count) => `per ${items(count)}`,
    openTheFolder: "Apri la cartella",
    makeThemAgain: "Ricrea",
    appearance: "Aspetto",
    appearanceNote: "Un tema e un colore principale. Foto e video si aprono sempre su sfondo nero.",
    theme: "Tema",
    accent: "Colore principale",
    themes: {
      system: "Come Windows",
      graphite: "Grafite",
      onyx: "Onice",
      charcoal: "Antracite",
      midnight: "Mezzanotte",
      light: "Carta",
    },
    accents: {
      blue: "Blu",
      violet: "Viola",
      teal: "Verde acqua",
      lime: "Lime",
      amber: "Ambra",
      rose: "Rosa",
    },
    language: "Lingua",
    languageNote: "Le parole dell’app. Date e numeri seguono il formato regionale di Windows.",
    sameAsWindows: "Come Windows",
    about: "Informazioni",
    version: (version) => `Gallery ${version}`,
    openSourceLicenses: "Licenze open source",

    welcome: "Benvenuto in Gallery",
    welcomeIntro:
      "Scegli le cartelle in cui si trovano le tue foto e i tuoi video. Gallery le esamina tutte, con tutte le loro sottocartelle, e mostra i file dove sono: non ne sposta, rinomina o modifica nessuno.",
    oneDriveNote: "I file salvati solo online restano esclusi finché non sono su questo PC.",
    files,
    inFolders: (count) => `in ${folders(count)}`,
    counting: "Conteggio…",
    chooseAnotherFolder: "Scegli un’altra cartella…",
    makeFolderAlbums: "Crea un album per ogni cartella",
    makeFolderAlbumsDetail: "Ogni cartella con foto o video diventa un album, con il suo nome.",
    watchTheseFolders: "Controlla queste cartelle",
    watchTheseFoldersDetail: "Nuove foto, nuovi video e nuove cartelle compaiono da soli.",
    start: "Inizia",
    startSummary: (folderCount, fileCount) => `${folders(folderCount)} · circa ${files(fileCount)}`,
    chooseAtLeastOne: "Scegli almeno una cartella.",
    dataNote: (directory) =>
      `Gallery conserva la raccolta e le miniature in ${directory}. L’indicizzazione avviene in background: puoi già sfogliare mentre lavora.`,

    // Dal telefono
    fromPhone: "Dal telefono",
    receivingState: { on: "In ricezione", off: "Spenta", failed: "Non si è avviata" },
    receive: "Ricevi",
    receiveSwitch: "Ricevi foto e video dal telefono",
    connectPhone: "Collega il telefono",
    connectPhoneNote: "Una rete per entrambi, poi una scansione: nessun indirizzo da digitare.",
    stepNetwork: "Metti il PC e il telefono sulla stessa rete",
    stepNetworkDetail:
      "Collega questo PC all’hotspot del telefono, oppure entrambi allo stesso Wi-Fi. Gallery trova da sé l’indirizzo del PC.",
    networkKinds: { wifi: "Wi-Fi", ethernet: "Ethernet", other: "Rete" },
    publicNetwork: "Windows la considera pubblica",
    guestNetworkHint: "Una rete ospiti tiene separati i suoi dispositivi: usa il Wi-Fi principale.",
    noNetwork:
      "Questo PC non è su una rete che un telefono possa raggiungere. Collegalo all’hotspot del telefono o a un Wi-Fi.",
    otherNetwork: "Altra rete",
    networkForPhone: "Rete per il telefono",
    stepScan: "Inquadra questo codice con la fotocamera del telefono",
    stepScanDetail: "Apre la pagina di Gallery nel browser del telefono. Nessuna app da installare.",
    noCamera: "Niente fotocamera? Nel browser del telefono:",
    passwordOnce: "Il telefono chiede la password una volta.",
    qrCodeLabel: "Codice che apre la pagina di Gallery sul telefono",
    receivingIsOff: "La ricezione è spenta",
    turnItOn: "Accendila",
    stepChoose: "Scegli foto e video sul telefono",
    stepChooseDetail:
      "Arrivano così come sono, a piena dimensione, nella cartella a destra: nella cronologia e nell’album della cartella.",
    safetyNote:
      "Finché la ricezione è accesa, un telefono su questa rete può inviare qui foto e video, nient’altro: non vede nulla di questo PC, e nessun file qui viene mai sovrascritto. Su un Wi-Fi che condividi con altri, una password nelle Impostazioni tiene fuori i loro telefoni.",
    safetyNotePassword:
      "Finché la ricezione è accesa, un telefono che conosce la password può inviare qui foto e video, nient’altro: non vede nulla di questo PC, e nessun file qui viene mai sovrascritto.",
    firewallNote:
      "La prima volta su una rete, Windows chiede se Gallery può ricevere su di essa: scegli Consenti. Windows considera l’hotspot di un telefono una rete pubblica, quindi consenti anche le reti pubbliche.",
    received: "Ricevuti",
    receivedNote: "La cartella dei file ricevuti è una cartella della raccolta a sé.",
    receivedThisWeek: (count) =>
      count === 0
        ? "Ancora niente ricevuto"
        : pick(count, `${items(count)} ricevuto questa settimana`, `${items(count)} ricevuti questa settimana`),
    changeFolder: "Cambia…",
    devices: { iPhone: "iPhone", iPad: "iPad", android: "Telefono Android", other: "Un telefono" },
    sendingOf: (done, total) => `invia ${n(done)} di ${n(total)}`,
    bytesOf: (done, total) => `${done} di ${total}`,
    timeLeft: (seconds) => {
      const minutes = Math.round(seconds / 60);
      return seconds < 60 ? "manca meno di un minuto" : one(minutes) ? "manca circa 1 minuto" : `mancano circa ${n(minutes)} minuti`;
    },
    receivedFile: "Ricevuto",
    alreadyThere: "Già su questo PC",
    nothingReceived: "Ciò che il telefono invia appare qui man mano che arriva.",
    showInTimeline: "Mostra nella cronologia",
    trayNote:
      "Gallery continua a ricevere anche con la finestra chiusa: aspetta nell’area di notifica, e il menu Start riapre la sua finestra.",
    receiveFailures: {
      portInUse: (port) =>
        `Un altro programma, o un secondo Gallery, usa la porta ${port}. Chiudilo, poi riaccendi la ricezione.`,
      folder: "La cartella dei file ricevuti non si può creare né scrivere. Scegline un’altra.",
      other: "La ricezione non si è avviata. Riaccendila.",
    },
    receiveAtStart: "Ricevi dal telefono all’avvio",
    receiveAtStartDetail: "Altrimenti accendi la ricezione nella pagina Dal telefono.",
    askPassword: "Chiedi una password",
    askPasswordDetail: "Il telefono la chiede una volta, prima di inviare. Serve su un Wi-Fi che condividi con altri.",
    password: "Password",
    newPassword: "Nuova password",
    passwordSet: "È impostata una password. Scrivine una nuova per cambiarla.",
    showPassword: "Mostra",
    hidePassword: "Nascondi",
    savePassword: "Salva",
    passwordSaved: "Ora i telefoni danno questa password una volta.",
    passwordRemoved: "Ora i telefoni inviano senza password.",
    windowCard: "Finestra",
    windowNote: "Quando Gallery è attivo e cosa fa quando chiudi la sua finestra.",
    stayInTray: "Resta nell’area di notifica",
    stayInTrayDetail: "Chiudendo la finestra, Gallery continua a ricevere e a seguire le cartelle. Lo chiudi dalla sua icona.",
    closeHintTitle: "Gallery resta nell’area di notifica",
    closeHintDetail:
      "Continua a ricevere dal tuo telefono e a seguire le tue cartelle. La sua icona e il menu Start riaprono la finestra; Esci da Gallery, sulla sua icona, lo chiude.",
    closeHintOk: "OK",
    startWithWindows: "Avvia con Windows",
    startWithWindowsDetail:
      "All’accesso Gallery si avvia nell’area di notifica, senza finestra, e tiene aggiornate le cartelle. Windows lo elenca in Impostazioni > App > Avvio.",
    closeHintStartWithWindows: "Avvia Gallery anche con Windows",
    quitGallery: "Esci da Gallery",
  };
}
