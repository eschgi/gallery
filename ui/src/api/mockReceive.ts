// Receiving from a phone, in the mock: a PC on the Wi-Fi "Home" (or on the phone's hotspot, ?network=hotspot), the
// week's deliveries (an iPhone's photos, videos and files today, an Android phone's files with a program held, two
// files on Thursday, photos on Tuesday), and, while receiving is on, an iPhone that sends six files, two of them there
// already, the rest arriving as the mock's clock moves (?tick=0 holds it still). The photos and videos that arrive are
// the library's newest, so the page shows their thumbnails; the other files join the files folder (mockFiles.ts).
// ?receive=on starts with receiving on, ?password=1 with a password.

import { FOLDER_NAMES, type MockFiles } from "./mockFiles";
import type { MockItem, MockLanguage } from "./mockLibrary";
import type { DeviceKind, ReceiveAddress, ReceivedFile, ReceiveStatus, SendingFile, SendingPhone } from "./types";

export interface MockReceiveOptions {
  on: boolean;
  network: "wifi" | "hotspot";
  password: boolean;
  language: MockLanguage;
}

const PORT = 27330;
const MB = 1024 * 1024;
/** What a phone sends in one tick of the clock. */
const BYTES_PER_TICK = 6 * MB;
const IPHONE = "a1b2c3d4e5f60718";
const ANDROID = "f0e1d2c3b4a59687";

const SENDING_NAMES: Record<MockLanguage, { tickets: string; packing: string }> = {
  en: { tickets: "Concert tickets.pdf", packing: "Packing list.docx" },
  de: { tickets: "Konzertkarten.pdf", packing: "Packliste.docx" },
  it: { tickets: "Biglietti del concerto.pdf", packing: "Lista per la valigia.docx" },
};

function wifi(ip: string, network: string, interfaceName: string, isPublic: boolean): ReceiveAddress {
  return { address: ip, url: `http://${ip}:${PORT}`, network, interface: interfaceName, kind: "wifi", public: isPublic };
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export interface MockReceiving {
  status(): ReceiveStatus;
  setReceiving(on: boolean): ReceiveStatus;
  setPassword(password: string | null): ReceiveStatus;
  pickFolder(): ReceiveStatus;
  pickFilesFolder(): ReceiveStatus;
  /** Where a file that arrived is, by its id: an item, a file of the files folder, or null while it is held. */
  find(id: string): ReceivedFile | undefined;
  keep(id: string): string;
  discard(id: string): void;
  /** Moves the phone's sending on by one tick; whether anything changed. */
  tick(): boolean;
}

interface Pending extends SendingFile {
  /** The item it becomes, for a photo or a video. */
  item: MockItem | null;
}

export function createMockReceiving(
  options: MockReceiveOptions,
  newest: readonly MockItem[],
  files: MockFiles,
  itemShown: (id: number) => boolean,
): MockReceiving {
  let on = false;
  let password = options.password;
  // Windows names Pictures in its language in Explorer, but the folder on disk is Pictures.
  let folder = `C:\\Users\\Anna\\Pictures\\${FOLDER_NAMES[options.language]}`;
  const addresses =
    options.network === "hotspot"
      ? [wifi("172.20.10.4", "Anna’s iPhone", "WLAN", true)]
      : [wifi("192.168.1.23", "Home", "WLAN", false)];
  const held = new Set<string>();

  const photos = newest.filter((item) => item.kind === "photo");
  const videos = newest.filter((item) => item.kind === "video");
  let nextPhoto = 0;
  let nextVideo = 0;
  const takePhoto = () => photos[nextPhoto++ % Math.max(1, photos.length)] ?? null;
  const takeVideo = () => videos[nextVideo++ % Math.max(1, videos.length)] ?? null;
  let count = 0;
  const ofItem = (item: MockItem, sender: string, device: DeviceKind, batch: string, at: string): ReceivedFile => ({
    id: `received-${(count += 1)}`,
    name: item.fileName,
    sizeBytes: item.sizeBytes,
    kind: item.kind,
    place: "library",
    receivedAt: at,
    device,
    sender,
    batch,
    duplicate: false,
    itemId: item.id,
    stamp: item.stamp,
  });
  const ofFile = (name: string, sender: string, batch: string): ReceivedFile => {
    const file = files.get(name)!;
    return {
      id: `received-${(count += 1)}`,
      name,
      sizeBytes: file.sizeBytes,
      kind: file.kind,
      place: "files",
      receivedAt: file.addedAt,
      device: file.device ?? "iPhone",
      sender,
      batch,
      duplicate: false,
      itemId: null,
      stamp: null,
    };
  };

  // The week's deliveries, the newest first.
  const received: ReceivedFile[] = [];
  const today = minutesAgo(20);
  for (let index = 0; index < 12; index += 1) {
    const item = takePhoto();
    if (item) received.push(ofItem(item, IPHONE, "iPhone", "batch-a", today));
  }
  for (let index = 0; index < 2; index += 1) {
    const item = takeVideo();
    if (item) received.push(ofItem(item, IPHONE, "iPhone", "batch-a", today));
  }
  for (const key of ["boarding", "plans", "memo"] as const) {
    received.push(ofFile(files.nameOf(key), IPHONE, "batch-a"));
  }
  const setup = files.nameOf("setup");
  held.add(setup);
  received.push({
    id: `received-${(count += 1)}`,
    name: setup,
    sizeBytes: Math.round(4.5 * MB),
    kind: "program",
    place: "held",
    receivedAt: minutesAgo(111),
    device: "android",
    sender: ANDROID,
    batch: "batch-b",
    duplicate: false,
    itemId: null,
    stamp: null,
  });
  for (const key of ["scan", "contacts"] as const) {
    received.push(ofFile(files.nameOf(key), ANDROID, "batch-b"));
  }
  for (const key of ["invoice", "tax"] as const) {
    received.push(ofFile(files.nameOf(key), IPHONE, "batch-c"));
  }
  const tuesday = minutesAgo(5 * 24 * 60 + 500);
  for (let index = 0; index < 21; index += 1) {
    const item = takePhoto();
    if (item) received.push(ofItem(item, IPHONE, "iPhone", "batch-d", tuesday));
  }
  for (let index = 0; index < 2; index += 1) {
    const item = takeVideo();
    if (item) received.push(ofItem(item, IPHONE, "iPhone", "batch-d", tuesday));
  }

  // What the iPhone sends while receiving is on: six files, two of them there already.
  const names = SENDING_NAMES[options.language];
  const batchTotal = 6;
  let batchDone = 0;
  let doneBytes = 0;
  let pending: Pending[] = [];
  const startSending = () => {
    if (batchDone > 0 || pending.length > 0) {
      return;
    }
    const first = takePhoto();
    if (first) {
      received.unshift(ofItem(first, IPHONE, "iPhone", "batch-e", minutesAgo(1)));
      batchDone += 1;
      doneBytes += first.sizeBytes;
    }
    const tickets = files.add(names.tickets, 380 * 1024, minutesAgo(1), "iPhone");
    received.unshift(ofFile(tickets, IPHONE, "batch-e"));
    batchDone += 1;
    doneBytes += 380 * 1024;
    const photo = takePhoto();
    const video = takeVideo();
    pending = [
      { id: "sending-1", name: "IMG_4826.HEIC", kind: "photo", sizeBytes: Math.round(3.1 * MB), receivedBytes: 2 * MB, item: photo },
      { id: "sending-2", name: "IMG_4827.MOV", kind: "video", sizeBytes: Math.round(48.2 * MB), receivedBytes: 0, item: video },
      { id: "sending-3", name: names.packing, kind: "document", sizeBytes: 64 * 1024, receivedBytes: 0, item: null },
      { id: "sending-4", name: "IMG_4828.HEIC", kind: "photo", sizeBytes: Math.round(2.6 * MB), receivedBytes: 0, item: takePhoto() },
    ];
  };
  const batchBytes = () => doneBytes + pending.reduce((sum, file) => sum + file.sizeBytes, 0);

  const sending = (): SendingPhone[] =>
    on && pending.length > 0
      ? [
          {
            id: IPHONE,
            device: "iPhone",
            filesDone: batchDone,
            filesTotal: batchTotal,
            bytesDone: doneBytes + pending.reduce((sum, file) => sum + file.receivedBytes, 0),
            bytesTotal: batchBytes(),
            secondsLeft: 65,
            batch: "batch-e",
            // The phone sends two at a time: the server knows of those alone.
            files: pending.slice(0, 2).map(({ item: _item, ...file }) => ({ ...file })),
          },
        ]
      : [];

  const there = (file: ReceivedFile) =>
    file.place === "held" ? held.has(file.name) : file.place === "files" ? files.has(file.name) : itemShown(file.itemId ?? -1);

  const status = (): ReceiveStatus => {
    const listed = received.filter(there);
    return {
      state: on ? "on" : "off",
      failure: null,
      port: PORT,
      folder,
      filesFolder: files.folder,
      addresses,
      password,
      computerName: "ANNA-PC",
      sending: sending(),
      received: listed.map((file) => ({ ...file })),
      receivedThisWeek: listed.filter((file) => !file.duplicate).length,
    };
  };

  const setReceiving = (value: boolean) => {
    on = value;
    if (on) {
      startSending();
    }
    return status();
  };
  if (options.on) {
    // Not through setReceiving: the library's items are not there yet to make a status of.
    on = true;
    startSending();
  }

  return {
    status,
    setReceiving,
    setPassword(value) {
      password = value !== null;
      return status();
    },
    pickFolder() {
      folder = "D:\\Photos\\From the phone";
      return status();
    },
    pickFilesFolder() {
      files.choose("D:\\Documents\\From the phone");
      return status();
    },
    find: (id) => received.find((file) => file.id === id && there(file)),
    keep(id) {
      const file = received.find((each) => each.id === id && each.place === "held" && held.has(each.name));
      if (!file) {
        throw new Error("not held");
      }
      held.delete(file.name);
      const name = files.add(file.name, file.sizeBytes, file.receivedAt, file.device);
      file.place = "files";
      file.name = name;
      return name;
    },
    discard(id) {
      const file = received.find((each) => each.id === id && each.place === "held");
      if (!file) {
        throw new Error("not held");
      }
      held.delete(file.name);
    },
    tick() {
      if (!on || pending.length === 0) {
        return false;
      }
      let budget = BYTES_PER_TICK;
      for (const file of pending.slice(0, 2)) {
        const take = Math.min(budget, file.sizeBytes - file.receivedBytes);
        file.receivedBytes += take;
        budget -= take;
      }
      for (const file of pending.filter((each) => each.receivedBytes >= each.sizeBytes)) {
        batchDone += 1;
        doneBytes += file.sizeBytes;
        if (file.item) {
          received.unshift({ ...ofItem(file.item, IPHONE, "iPhone", "batch-e", minutesAgo(0)), name: file.name });
        } else {
          const name = files.add(file.name, file.sizeBytes, minutesAgo(0), "iPhone");
          received.unshift(ofFile(name, IPHONE, "batch-e"));
        }
      }
      pending = pending.filter((file) => file.receivedBytes < file.sizeBytes);
      return true;
    },
  };
}
