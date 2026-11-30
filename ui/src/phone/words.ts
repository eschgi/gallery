// The phone's page in English, German and Italian, by the phone's own language. English is the source the others are
// typed by; German says Sie and Italian tu, as the app's words do (docs/ui.md, Words).

export type PhoneLanguage = "en" | "de" | "it";

export interface PhoneFormat {
  number(value: number): string;
  bytes(bytes: number): string;
  one(count: number): boolean;
}

function en(f: PhoneFormat) {
  const n = f.number;
  return {
    title: (computer: string) => `Send to ${computer}`,
    intro: "Any file on this phone, as it is and in full size. Nothing on this phone changes.",
    photosGoTo: "Photos and videos",
    photosWhere: (folder: string) => `${folder}, in Gallery’s timeline`,
    filesGoTo: "Everything else",
    choose: "Choose files",
    asTheyAre: "Photos, videos, documents: anything.",
    keepOpen: "Keep this page open while sending.",
    passwordFor: (computer: string) => `Password for ${computer}`,
    askedOnce: "Asked once: this phone keeps it until Gallery’s password changes.",
    wrongPassword: "That is not the password.",
    tooManyAttempts: "Too many wrong passwords: wait a moment, then try again.",
    sentOf: (done: number, total: number) => `${n(done)} of ${n(total)} sent`,
    bytesOf: (done: number, total: number) => `${f.bytes(done)} of ${f.bytes(total)}`,
    size: (bytes: number) => f.bytes(bytes),
    timeLeft: (seconds: number) => {
      const minutes = Math.round(seconds / 60);
      return seconds < 60 ? "Less than a minute left" : f.one(minutes) ? "About 1 minute left" : `About ${n(minutes)} minutes left`;
    },
    chooseMore: "Choose more",
    waiting: "Waiting",
    sent: "Sent",
    failures: {
      noSpace: "The PC’s drive is full",
      tooLargeForDrive: "Too large for the PC’s drive",
      tooMany: "Too many at once",
      other: "Not sent",
    },
    tryAgain: "Try again",
    allSent: (count: number) => (f.one(count) ? "1 file sent" : `${n(count)} files sent`),
    allSentDetail: (computer: string, folder: string) =>
      `They are on ${computer} now: the photos and videos in Gallery’s timeline, the rest in ${folder}.`,
    heldMeta: (size: string, computer: string) => `${size} · a program: ${computer} asks first`,
    heldNote: (name: string, computer: string) =>
      `${name} is a program, so it waits on ${computer} until someone there keeps it.`,
    someFailed: (count: number) => (f.one(count) ? "1 could not be sent" : `${n(count)} could not be sent`),
    sendMore: "Send more",
    waitingForPc: (computer: string) =>
      `Waiting for ${computer}: is Receive still on there, and this phone on the same network?`,
    unreachableTitle: "Gallery is not answering",
    unreachableText: "Is Receive on in Gallery on the PC, and this phone on the same network?",
    restoredTitle: "Sending stopped when the page closed",
    restoredGhosts: (count: number) =>
      f.one(count)
        ? "1 file has to be chosen again; the rest goes on by itself."
        : `${n(count)} files have to be chosen again; the rest goes on by itself.`,
    chooseAgain: "Choose them again",
    leaveThem: "Leave them out",
  };
}

export type PhoneWords = ReturnType<typeof en>;

function de(f: PhoneFormat): PhoneWords {
  const n = f.number;
  return {
    title: (computer) => `An ${computer} senden`,
    intro: "Jede Datei auf diesem Handy, unverändert und in voller Größe. Auf diesem Handy ändert sich nichts.",
    photosGoTo: "Fotos und Videos",
    photosWhere: (folder) => `${folder}, in der Zeitachse von Gallery`,
    filesGoTo: "Alles andere",
    choose: "Dateien auswählen",
    asTheyAre: "Fotos, Videos, Dokumente: alles.",
    keepOpen: "Lassen Sie diese Seite offen, solange gesendet wird.",
    passwordFor: (computer) => `Passwort für ${computer}`,
    askedOnce: "Nur einmal: Dieses Handy behält es, bis sich das Passwort von Gallery ändert.",
    wrongPassword: "Das ist nicht das Passwort.",
    tooManyAttempts: "Zu viele falsche Passwörter: Warten Sie einen Moment und versuchen Sie es erneut.",
    sentOf: (done, total) => `${n(done)} von ${n(total)} gesendet`,
    bytesOf: (done, total) => `${f.bytes(done)} von ${f.bytes(total)}`,
    size: (bytes) => f.bytes(bytes),
    timeLeft: (seconds) => {
      const minutes = Math.round(seconds / 60);
      return seconds < 60 ? "Noch weniger als eine Minute" : f.one(minutes) ? "Noch etwa 1 Minute" : `Noch etwa ${n(minutes)} Minuten`;
    },
    chooseMore: "Weitere auswählen",
    waiting: "Wartet",
    sent: "Gesendet",
    failures: {
      noSpace: "Das Laufwerk des PCs ist voll",
      tooLargeForDrive: "Zu groß für das Laufwerk des PCs",
      tooMany: "Zu viele auf einmal",
      other: "Nicht gesendet",
    },
    tryAgain: "Erneut versuchen",
    allSent: (count) => (f.one(count) ? "1 Datei gesendet" : `${n(count)} Dateien gesendet`),
    allSentDetail: (computer, folder) =>
      `Sie sind jetzt auf ${computer}: die Fotos und Videos in der Zeitachse von Gallery, der Rest in ${folder}.`,
    heldMeta: (size, computer) => `${size} · ein Programm: ${computer} fragt zuerst`,
    heldNote: (name, computer) =>
      `${name} ist ein Programm und wartet deshalb auf ${computer}, bis es dort jemand behält.`,
    someFailed: (count) => (f.one(count) ? "1 konnte nicht gesendet werden" : `${n(count)} konnten nicht gesendet werden`),
    sendMore: "Weitere senden",
    waitingForPc: (computer) =>
      `Warten auf ${computer}: Ist der Empfang dort noch an und dieses Handy im selben Netzwerk?`,
    unreachableTitle: "Gallery antwortet nicht",
    unreachableText: "Ist der Empfang in Gallery auf dem PC an und dieses Handy im selben Netzwerk?",
    restoredTitle: "Das Senden hielt an, als die Seite geschlossen wurde",
    restoredGhosts: (count) =>
      f.one(count)
        ? "1 Datei muss erneut ausgewählt werden; der Rest geht von selbst weiter."
        : `${n(count)} Dateien müssen erneut ausgewählt werden; der Rest geht von selbst weiter.`,
    chooseAgain: "Erneut auswählen",
    leaveThem: "Weglassen",
  };
}

function it(f: PhoneFormat): PhoneWords {
  const n = f.number;
  return {
    title: (computer) => `Invia a ${computer}`,
    intro: "Qualsiasi file di questo telefono, così com’è e a piena dimensione. Su questo telefono non cambia nulla.",
    photosGoTo: "Foto e video",
    photosWhere: (folder) => `${folder}, nella cronologia di Gallery`,
    filesGoTo: "Tutto il resto",
    choose: "Scegli i file",
    asTheyAre: "Foto, video, documenti: qualsiasi cosa.",
    keepOpen: "Tieni aperta questa pagina mentre invii.",
    passwordFor: (computer) => `Password per ${computer}`,
    askedOnce: "Solo una volta: questo telefono la ricorda finché la password di Gallery non cambia.",
    wrongPassword: "Non è la password.",
    tooManyAttempts: "Troppe password sbagliate: aspetta un momento, poi riprova.",
    sentOf: (done, total) => `${n(done)} di ${n(total)} inviati`,
    bytesOf: (done, total) => `${f.bytes(done)} di ${f.bytes(total)}`,
    size: (bytes) => f.bytes(bytes),
    timeLeft: (seconds) => {
      const minutes = Math.round(seconds / 60);
      return seconds < 60 ? "Manca meno di un minuto" : f.one(minutes) ? "Manca circa 1 minuto" : `Mancano circa ${n(minutes)} minuti`;
    },
    chooseMore: "Scegline altri",
    waiting: "In attesa",
    sent: "Inviato",
    failures: {
      noSpace: "Il disco del PC è pieno",
      tooLargeForDrive: "Troppo grande per il disco del PC",
      tooMany: "Troppi in una volta",
      other: "Non inviato",
    },
    tryAgain: "Riprova",
    allSent: (count) => (f.one(count) ? "1 file inviato" : `${n(count)} file inviati`),
    allSentDetail: (computer, folder) =>
      `Ora sono su ${computer}: le foto e i video nella cronologia di Gallery, il resto in ${folder}.`,
    heldMeta: (size, computer) => `${size} · un programma: ${computer} chiede prima`,
    heldNote: (name, computer) =>
      `${name} è un programma, quindi aspetta su ${computer} finché qualcuno lì non lo tiene.`,
    someFailed: (count) => (f.one(count) ? "1 non è stato inviato" : `${n(count)} non sono stati inviati`),
    sendMore: "Invia altri",
    waitingForPc: (computer) =>
      `In attesa di ${computer}: la ricezione è ancora accesa, e questo telefono è sulla stessa rete?`,
    unreachableTitle: "Gallery non risponde",
    unreachableText: "In Gallery sul PC la ricezione è accesa, e questo telefono è sulla stessa rete?",
    restoredTitle: "L’invio si è fermato quando la pagina si è chiusa",
    restoredGhosts: (count) =>
      f.one(count)
        ? "1 file va scelto di nuovo; il resto continua da sé."
        : `${n(count)} file vanno scelti di nuovo; il resto continua da sé.`,
    chooseAgain: "Sceglili di nuovo",
    leaveThem: "Lasciali fuori",
  };
}

/** The phone's language among English, German and Italian, English otherwise. */
export function phoneLanguage(languages: readonly string[]): PhoneLanguage {
  for (const language of languages) {
    const primary = language.toLowerCase().split("-")[0];
    if (primary === "en" || primary === "de" || primary === "it") {
      return primary;
    }
  }
  return "en";
}

export function phoneFormat(language: PhoneLanguage): PhoneFormat {
  const numbers = new Intl.NumberFormat(language);
  const plural = new Intl.PluralRules(language);
  const units = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;
  return {
    number: (value) => numbers.format(value),
    one: (count) => plural.select(count) === "one",
    // As the app counts them, and Windows' Explorer: in 1024s, one decimal below 100.
    bytes: (bytes) => {
      let value = Math.max(0, bytes);
      let index = 0;
      while (value >= 1024 && index < units.length - 1) {
        value /= 1024;
        index += 1;
      }
      const digits = index === 0 || value >= 100 ? 0 : 1;
      return new Intl.NumberFormat(language, {
        style: "unit",
        unit: units[index],
        unitDisplay: "short",
        maximumFractionDigits: digits,
      }).format(value);
    },
  };
}

export function phoneWords(language: PhoneLanguage): PhoneWords {
  const format = phoneFormat(language);
  return language === "de" ? de(format) : language === "it" ? it(format) : en(format);
}
