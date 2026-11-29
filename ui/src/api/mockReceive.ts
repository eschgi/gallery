// Receiving from a phone, in the mock: a PC on the Wi-Fi "Home" (or on the phone's hotspot, ?network=hotspot), and,
// while receiving is on, an iPhone that sends a batch of fourteen files, nine of them sent already, the rest arriving
// as the mock's clock moves (?tick=0 holds it still). The files that arrive are the library's newest photos, so the
// page shows their thumbnails. ?receive=on starts with receiving on, ?password=1 with a password.

import type { MockItem, MockLanguage } from "./mockLibrary";
import type { ReceiveAddress, ReceivedFile, ReceiveStatus, SendingPhone } from "./types";

export interface MockReceiveOptions {
  on: boolean;
  network: "wifi" | "hotspot";
  password: boolean;
  language: MockLanguage;
}

/** The upload folder's name, as the app makes it in the UI's language (app/src/words.rs). */
const FOLDER_NAMES: Record<MockLanguage, string> = { en: "From phone", de: "Vom Handy", it: "Dal telefono" };
const PORT = 27330;
const MB = 1024 * 1024;
/** What a phone sends in one tick of the clock. */
const BYTES_PER_TICK = 6 * MB;

function wifi(ip: string, network: string, interfaceName: string, isPublic: boolean): ReceiveAddress {
  return { address: ip, url: `http://${ip}:${PORT}`, network, interface: interfaceName, kind: "wifi", public: isPublic };
}

const minuteAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const arrived = (item: MockItem, minutesAgo: number): ReceivedFile => ({
  id: `received-${item.id}`,
  name: item.fileName,
  sizeBytes: item.sizeBytes,
  kind: item.kind,
  receivedAt: minuteAgo(minutesAgo),
  device: "iPhone",
  duplicate: false,
  itemId: item.id,
  stamp: item.stamp,
});

export interface MockReceiving {
  status(): ReceiveStatus;
  setReceiving(on: boolean): ReceiveStatus;
  setPassword(password: string | null): ReceiveStatus;
  pickFolder(): ReceiveStatus;
  /** Moves the phone's sending on by one tick; whether anything changed. */
  tick(): boolean;
}

export function createMockReceiving(options: MockReceiveOptions, newest: readonly MockItem[]): MockReceiving {
  let on = options.on;
  let password = options.password;
  // Windows names Pictures in its language in Explorer, but the folder on disk is Pictures.
  let folder = `C:\\Users\\Anna\\Pictures\\${FOLDER_NAMES[options.language]}`;
  const addresses =
    options.network === "hotspot"
      ? [wifi("172.20.10.4", "Anna’s iPhone", "WLAN", true)]
      : [wifi("192.168.1.23", "Home", "WLAN", false)];

  // What arrived earlier today, and the batch on its way.
  const photos = newest.filter((item) => item.kind === "photo");
  let next = 0;
  const received: ReceivedFile[] = [];
  for (let index = 0; index < 4 && next < photos.length; index += 1, next += 1) {
    received.push(arrived(photos[next]!, 1 + index));
  }

  const batchTotal = 14;
  let batchDone = 9;
  let doneBytes = 182 * MB;
  const batchBytes = 310 * MB;
  let files = [
    { id: "sending-1", name: "IMG_4826.HEIC", sizeBytes: Math.round(3.1 * MB), receivedBytes: Math.round(2 * MB) },
    { id: "sending-2", name: "IMG_4827.MOV", sizeBytes: Math.round(48.2 * MB), receivedBytes: 0 },
  ];

  const sending = (): SendingPhone[] =>
    on && batchDone < batchTotal
      ? [
          {
            id: "a1b2c3d4e5f60718",
            device: "iPhone",
            filesDone: batchDone,
            filesTotal: batchTotal,
            bytesDone: doneBytes + files.reduce((sum, file) => sum + file.receivedBytes, 0),
            bytesTotal: batchBytes,
            secondsLeft: 65,
            files: files.map((file) => ({ ...file })),
          },
        ]
      : [];

  const status = (): ReceiveStatus => ({
    state: on ? "on" : "off",
    failure: null,
    port: PORT,
    folder,
    addresses,
    password,
    computerName: "ANNA-PC",
    sending: sending(),
    received: received.map((file) => ({ ...file })),
    receivedThisWeek: received.filter((file) => !file.duplicate).length,
  });

  return {
    status,
    setReceiving(value) {
      on = value;
      return status();
    },
    setPassword(value) {
      password = value !== null;
      return status();
    },
    pickFolder() {
      folder = "D:\\Photos\\From the phone";
      return status();
    },
    tick() {
      if (!on || batchDone >= batchTotal) {
        return false;
      }
      let budget = BYTES_PER_TICK;
      for (const file of files) {
        const take = Math.min(budget, file.sizeBytes - file.receivedBytes);
        file.receivedBytes += take;
        budget -= take;
      }
      const complete = files.filter((file) => file.receivedBytes >= file.sizeBytes);
      for (const file of complete) {
        batchDone += 1;
        doneBytes += file.sizeBytes;
        const item = photos[next % Math.max(1, photos.length)];
        next += 1;
        if (item) {
          received.unshift({ ...arrived(item, 0), id: `${file.id}-${batchDone}`, name: file.name });
        }
      }
      files = files.filter((file) => file.receivedBytes < file.sizeBytes);
      while (files.length < 2 && batchDone + files.length < batchTotal) {
        const number = 4828 + batchDone + files.length;
        files.push({ id: `sending-${number}`, name: `IMG_${number}.HEIC`, sizeBytes: Math.round(2.6 * MB), receivedBytes: 0 });
      }
      return true;
    },
  };
}
