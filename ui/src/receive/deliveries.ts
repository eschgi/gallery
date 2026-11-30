// What arrived from phones, as the page From phone shows it: one delivery for the files a phone chose at once (its
// batch), the newest first; a phone's files without a batch (an older page) go together while they come close together.

import type { DeviceKind, ReceivedFile } from "../api/types";

export interface Delivery {
  key: string;
  sender: string;
  device: DeviceKind;
  /** When its newest file arrived. */
  at: string;
  /** Photos and videos, in the upload folder: the timeline shows them. */
  items: ReceivedFile[];
  /** Any other file, in the files folder: programs, scripts and shortcuts too. */
  files: ReceivedFile[];
}

/** The last two names of a path, as the pages say where a file goes: Downloads › From phone. */
export function folderInWords(path: string): string {
  return path.split(/[\\/]/).filter((part) => part !== "").slice(-2).join(" › ");
}

/** Files a phone sent without a batch belong together while each came at most this long after the one before. */
const TOGETHER_MS = 10 * 60_000;

/** The deliveries of the files that arrived, which come the newest first. */
export function deliveries(received: readonly ReceivedFile[]): Delivery[] {
  const byBatch = new Map<string, Delivery>();
  const list: Delivery[] = [];
  let loose: { delivery: Delivery; last: number } | null = null;
  for (const file of received) {
    let delivery: Delivery | undefined;
    if (file.batch !== null) {
      const key = `${file.sender}|${file.batch}`;
      delivery = byBatch.get(key);
      if (!delivery) {
        delivery = { key, sender: file.sender, device: file.device, at: file.receivedAt, items: [], files: [] };
        byBatch.set(key, delivery);
        list.push(delivery);
      }
    } else {
      const at = Date.parse(file.receivedAt);
      if (loose && loose.delivery.sender === file.sender && Math.abs(loose.last - at) <= TOGETHER_MS) {
        delivery = loose.delivery;
        loose.last = at;
      } else {
        delivery = {
          key: `${file.sender}|${file.id}`,
          sender: file.sender,
          device: file.device,
          at: file.receivedAt,
          items: [],
          files: [],
        };
        list.push(delivery);
        loose = { delivery, last: at };
      }
    }
    if (file.receivedAt > delivery.at) {
      delivery.at = file.receivedAt;
    }
    if (file.place === "files") {
      delivery.files.push(file);
    } else {
      delivery.items.push(file);
    }
  }
  return list.sort((a, b) => b.at.localeCompare(a.at));
}

/** How many photos and videos a delivery holds. */
export function countKinds(files: readonly ReceivedFile[]): { photos: number; videos: number } {
  let videos = 0;
  for (const file of files) {
    if (file.kind === "video") {
      videos += 1;
    }
  }
  return { photos: files.length - videos, videos };
}
