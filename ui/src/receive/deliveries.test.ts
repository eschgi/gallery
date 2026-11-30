import { describe, expect, it } from "vitest";
import type { ReceivedFile } from "../api/types";
import { countKinds, deliveries } from "./deliveries";

let count = 0;
function file(part: Partial<ReceivedFile>): ReceivedFile {
  count += 1;
  return {
    id: `u${count}`,
    name: `IMG_${count}.HEIC`,
    sizeBytes: 100,
    kind: "photo",
    place: "library",
    receivedAt: "2026-11-29T15:42:00Z",
    device: "iPhone",
    sender: "phone-a",
    batch: "b1",
    duplicate: false,
    itemId: count,
    stamp: 1,
    ...part,
  };
}

describe("deliveries", () => {
  it("puts the files a phone chose at once together, by where they went, programs with the other files", () => {
    const list = deliveries([
      file({ name: "Boarding pass.pdf", kind: "pdf", place: "files", receivedAt: "2026-11-29T15:43:00Z" }),
      file({ kind: "video" }),
      file({ name: "setup.exe", kind: "program", place: "files", sender: "phone-b", batch: "b2", device: "android" }),
      file({}),
      file({ receivedAt: "2026-11-26T18:10:00Z", batch: "b0" }),
    ]);
    expect(list.map((delivery) => delivery.key)).toEqual(["phone-a|b1", "phone-b|b2", "phone-a|b0"]);
    const [today, android] = list;
    expect(today!.at).toBe("2026-11-29T15:43:00Z");
    expect(today!.files.map((each) => each.name)).toEqual(["Boarding pass.pdf"]);
    expect(countKinds(today!.items)).toEqual({ photos: 1, videos: 1 });
    expect(android!.files.map((each) => each.name)).toEqual(["setup.exe"]);
    expect(android!.items).toEqual([]);
    expect(android!.device).toBe("android");
  });

  it("keeps a phone's files without a batch together while they come close together", () => {
    const list = deliveries([
      file({ batch: null, receivedAt: "2026-11-29T15:42:00Z" }),
      file({ batch: null, receivedAt: "2026-11-29T15:35:00Z" }),
      file({ batch: null, receivedAt: "2026-11-29T12:00:00Z" }),
      file({ batch: null, sender: "phone-b", receivedAt: "2026-11-29T11:59:00Z" }),
    ]);
    expect(list.map((delivery) => delivery.items.length)).toEqual([2, 1, 1]);
  });
});
