// A made-up library for the mock backend: a few years of days in folders as people keep them, drawn from the stand-in
// photos and clips in dev/public. Deterministic, so that the screenshots and the tests see the same library each time.

import type { CameraInfo, ItemKind, Location, TakenSource } from "./types";

export type MockLanguage = "en" | "de" | "it";

type Theme = "alps" | "city" | "forest" | "sea" | "trip";

export interface MockItem {
  id: number;
  kind: ItemKind;
  fileName: string;
  folderId: number;
  /** The stand-in photo, without its extension: also a video's poster. */
  photo: string;
  /** The stand-in clip of a video. */
  clip: string | null;
  aspect: number;
  width: number;
  height: number;
  durationMs: number;
  takenLocal: string;
  takenOffsetMinutes: number | null;
  takenSource: TakenSource;
  modifiedAt: string;
  addedAt: string;
  sizeBytes: number;
  format: string;
  camera: CameraInfo | null;
  location: Location | null;
  viewable: boolean;
  stamp: number;
}

export interface MockFolder {
  id: number;
  libraryFolderId: number;
  path: string;
  parentPath: string;
  name: string;
}

export interface MockLibraryFolder {
  id: number;
  path: string;
}

export interface MockOwnAlbum {
  id: number;
  name: string;
  itemIds: number[];
  changedAt: string;
}

export interface MockLibrary {
  libraryFolders: MockLibraryFolder[];
  folders: MockFolder[];
  items: MockItem[];
  ownAlbums: MockOwnAlbum[];
}

const PHOTOS: Record<Theme, readonly (readonly [string, number])[]> = {
  alps: [
    ["alps-01", 1.5],
    ["alps-02", 4 / 3],
    ["alps-03", 0.75],
    ["alps-04", 16 / 9],
    ["alps-05", 1.5],
    ["alps-06", 2 / 3],
    ["alps-07", 1.5],
    ["alps-08", 2],
    ["alps-09", 1],
  ],
  city: [
    ["city-01", 1.5],
    ["city-02", 0.75],
    ["city-03", 4 / 3],
    ["city-04", 16 / 9],
    ["city-05", 1],
  ],
  forest: [
    ["forest-01", 1.5],
    ["forest-02", 4 / 3],
    ["forest-03", 1],
    ["forest-04", 2 / 3],
    ["forest-05", 1.5],
    ["forest-06", 16 / 9],
    ["forest-07", 0.75],
  ],
  sea: [
    ["sea-01", 1.5],
    ["sea-02", 0.75],
    ["sea-03", 16 / 9],
    ["sea-04", 4 / 3],
    ["sea-05", 1.5],
  ],
  trip: [
    ["trip-01", 16 / 9],
    ["trip-02", 4 / 3],
    ["trip-03", 1.5],
    ["trip-04", 1.5],
    ["trip-05", 0.75],
    ["trip-06", 16 / 9],
    ["trip-07", 1],
  ],
};

/** Each theme's clip: its poster photo, its aspect and its length. */
const CLIPS: Record<Theme, { photo: string; aspect: number; durationMs: number }> = {
  alps: { photo: "hero-alps", aspect: 1.5, durationMs: 12_000 },
  city: { photo: "city-04", aspect: 16 / 9, durationMs: 15_000 },
  forest: { photo: "forest-06", aspect: 16 / 9, durationMs: 10_000 },
  sea: { photo: "sea-03", aspect: 16 / 9, durationMs: 8_000 },
  trip: { photo: "trip-06", aspect: 16 / 9, durationMs: 11_000 },
};

type CameraKey = "sony" | "fuji" | "phone" | "none";

const CAMERAS: Record<Exclude<CameraKey, "none">, { make: string; model: string; lens: string; long: number }> = {
  sony: { make: "SONY", model: "ILCE-7M4", lens: "FE 24-70mm F2.8 GM II", long: 6000 },
  fuji: { make: "FUJIFILM", model: "X-T5", lens: "XF16-80mmF4 R OIS WR", long: 7728 },
  phone: { make: "Apple", model: "iPhone 15 Pro", lens: "iPhone 15 Pro back triple camera 6.765mm f/1.78", long: 4032 },
};

interface Place {
  latitude: number;
  longitude: number;
  altitudeM: number | null;
}

interface DaySpec {
  day: string;
  count: number;
  videos?: number;
  /** The hours the day's items fall between. */
  hours?: readonly [number, number];
  /** Exact times, `16:42:07`, in place of drawn ones. */
  times?: readonly string[];
}

interface FolderSpec {
  library: number;
  path: string;
  themes: readonly Theme[];
  camera: CameraKey;
  place: Place | null;
  offset: number | "europe";
  days: readonly DaySpec[];
}

function days(from: string, to: string, count: (index: number) => number, videos = 1): DaySpec[] {
  const result: DaySpec[] = [];
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  let index = 0;
  for (let time = start; time <= end; time += 86_400_000) {
    result.push({ day: new Date(time).toISOString().slice(0, 10), count: count(index), videos: index % 2 === 0 ? videos : 0 });
    index += 1;
  }
  return result;
}

const PHOTOS_2026 = "D:\\Photos\\2026";
const PHOTOS_2025 = "D:\\Photos\\2025";
const PHOTOS_2024 = "D:\\Photos\\2024";
const PICTURES = "C:\\Users\\Anna\\Pictures";
const VIDEOS = "C:\\Users\\Anna\\Videos";

const LIBRARY_FOLDERS: MockLibraryFolder[] = [
  { id: 1, path: "D:\\Photos" },
  { id: 2, path: PICTURES },
  { id: 3, path: VIDEOS },
];

const counts = (...values: number[]) => (index: number) => values[index % values.length]!;

const FOLDERS: FolderSpec[] = [
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-11 Alps weekend`,
    themes: ["alps"],
    camera: "sony",
    place: { latitude: 46.5584, longitude: 7.9824, altitudeM: 2061 },
    offset: 60,
    days: [
      {
        day: "2026-11-28",
        count: 9,
        videos: 1,
        times: ["16:58:44", "16:53:02", "16:48:19", "16:42:07", "15:31:40", "13:20:05", "11:47:52", "10:05:10", "09:12:33"],
      },
      { day: "2026-11-27", count: 5, videos: 1, times: ["17:21:09", "16:02:45", "14:38:30", "12:11:02", "10:47:55"] },
    ],
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-11 Zurich by night`,
    themes: ["city"],
    camera: "sony",
    place: { latitude: 47.3769, longitude: 8.5417, altitudeM: 408 },
    offset: 60,
    days: [{ day: "2026-11-22", count: 7, videos: 1, hours: [17, 22] }],
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-11 Forest walk`,
    themes: ["forest"],
    camera: "sony",
    place: { latitude: 47.2569, longitude: 8.5583, altitudeM: 520 },
    offset: 60,
    days: [{ day: "2026-11-14", count: 5, videos: 1, hours: [10, 15] }],
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-11 Seaside weekend`,
    themes: ["sea"],
    camera: "fuji",
    place: { latitude: 44.3489, longitude: 9.1553, altitudeM: 5 },
    offset: 60,
    days: [
      { day: "2026-11-08", count: 11, videos: 1, hours: [9, 17] },
      { day: "2026-11-07", count: 14, hours: [10, 18] },
    ],
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-10 Road trip`,
    themes: ["trip"],
    camera: "fuji",
    place: { latitude: 37.2982, longitude: -113.0263, altitudeM: 1200 },
    offset: -360,
    days: [
      { day: "2026-10-31", count: 7, videos: 1, hours: [8, 18] },
      ...days("2026-10-24", "2026-10-30", counts(12, 18, 9, 15, 6, 21, 11)),
    ],
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-08 Lisbon`,
    themes: ["city", "sea"],
    camera: "fuji",
    place: { latitude: 38.7223, longitude: -9.1393, altitudeM: 60 },
    offset: 60,
    days: days("2026-08-10", "2026-08-16", counts(14, 22, 9, 30, 17, 8, 12)),
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-07 Provence`,
    themes: ["forest", "trip"],
    camera: "fuji",
    place: { latitude: 43.837, longitude: 5.9837, altitudeM: 560 },
    offset: 120,
    days: days("2026-07-18", "2026-07-25", counts(16, 11, 24, 8, 19, 13, 27, 10)),
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-06 Balloon festival`,
    themes: ["trip"],
    camera: "sony",
    place: { latitude: 46.4747, longitude: 7.131, altitudeM: 958 },
    offset: 120,
    days: days("2026-06-13", "2026-06-14", counts(34, 22), 2),
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-03 Desert`,
    themes: ["trip"],
    camera: "sony",
    place: { latitude: 29.5759, longitude: 35.4196, altitudeM: 950 },
    offset: 180,
    days: days("2026-03-05", "2026-03-12", counts(9, 14, 21, 7, 16, 12, 5, 10)),
  },
  {
    library: 1,
    path: `${PHOTOS_2026}\\2026-02 Ski week`,
    themes: ["alps"],
    camera: "sony",
    place: { latitude: 46.0207, longitude: 7.7491, altitudeM: 1608 },
    offset: 60,
    days: days("2026-02-14", "2026-02-21", counts(12, 8, 17, 6, 14, 9, 20, 11)),
  },
  {
    library: 1,
    path: `${PHOTOS_2025}\\2025-12 Christmas`,
    themes: ["city"],
    camera: "fuji",
    place: null,
    offset: 60,
    days: days("2025-12-24", "2025-12-26", counts(26, 18, 9)),
  },
  {
    library: 1,
    path: `${PHOTOS_2025}\\2025-10 Autumn`,
    themes: ["forest"],
    camera: "sony",
    place: { latitude: 47.3, longitude: 8.6, altitudeM: 600 },
    offset: 120,
    days: ["2025-10-04", "2025-10-05", "2025-10-11", "2025-10-18", "2025-10-19", "2025-10-25"].map((day, index) => ({
      day,
      count: counts(11, 7, 15, 9, 13, 6)(index),
      videos: index % 3 === 0 ? 1 : 0,
    })),
  },
  {
    library: 1,
    path: `${PHOTOS_2025}\\2025-09 Northern lights`,
    themes: ["alps", "sea"],
    camera: "sony",
    place: { latitude: 69.6492, longitude: 18.9553, altitudeM: 10 },
    offset: 120,
    days: days("2025-09-20", "2025-09-24", counts(8, 19, 12, 24, 7)).map((spec) => ({ ...spec, hours: [18, 23] })),
  },
  {
    library: 1,
    path: `${PHOTOS_2025}\\2025-08 Beach house`,
    themes: ["sea"],
    camera: "fuji",
    place: { latitude: 54.9079, longitude: 8.3101, altitudeM: 4 },
    offset: 120,
    days: days("2025-08-02", "2025-08-09", counts(15, 9, 21, 12, 6, 18, 10, 14)),
  },
  {
    library: 1,
    path: `${PHOTOS_2025}\\2025-05 Garden`,
    themes: ["forest"],
    camera: "fuji",
    place: null,
    offset: 120,
    days: ["2025-05-03", "2025-05-10", "2025-05-17", "2025-05-24", "2025-05-31"].map((day, index) => ({
      day,
      count: counts(9, 14, 6, 11, 8)(index),
    })),
  },
  {
    library: 1,
    path: `${PHOTOS_2025}\\2025-04 Lake weekend`,
    themes: ["sea", "alps"],
    camera: "sony",
    place: { latitude: 46.6863, longitude: 7.69, altitudeM: 558 },
    offset: 120,
    days: days("2025-04-12", "2025-04-13", counts(23, 17)),
  },
  {
    library: 1,
    path: `${PHOTOS_2024}\\2024-12 New York`,
    themes: ["city"],
    camera: "sony",
    place: { latitude: 40.7128, longitude: -74.006, altitudeM: 10 },
    offset: -300,
    days: days("2024-12-27", "2024-12-31", counts(18, 25, 14, 21, 30)),
  },
  {
    library: 1,
    path: `${PHOTOS_2024}\\2024-08 Alps`,
    themes: ["alps"],
    camera: "sony",
    place: { latitude: 46.6242, longitude: 8.0414, altitudeM: 1034 },
    offset: 120,
    days: days("2024-08-03", "2024-08-10", counts(13, 20, 8, 16, 11, 24, 9, 15)),
  },
  {
    library: 1,
    path: `${PHOTOS_2024}\\2024-06 Lake Como`,
    themes: ["sea"],
    camera: "fuji",
    place: { latitude: 45.9937, longitude: 9.2577, altitudeM: 199 },
    offset: 120,
    days: days("2024-06-15", "2024-06-20", counts(17, 10, 22, 13, 8, 19)),
  },
  {
    library: 1,
    path: `${PHOTOS_2024}\\2024-02 Snow days`,
    themes: ["alps"],
    camera: "sony",
    place: { latitude: 46.8027, longitude: 9.836, altitudeM: 1560 },
    offset: 60,
    days: ["2024-02-10", "2024-02-11", "2024-02-24"].map((day, index) => ({ day, count: counts(14, 9, 18)(index) })),
  },
];

/** Every few days from 2023 to now: what a phone's camera roll holds. */
function cameraRollDays(random: () => number): DaySpec[] {
  const result: DaySpec[] = [];
  let time = Date.parse("2023-01-03T00:00:00Z");
  const end = Date.parse("2026-11-26T00:00:00Z");
  while (time <= end) {
    const count = 1 + Math.floor(random() * 7);
    result.push({ day: new Date(time).toISOString().slice(0, 10), count, videos: random() < 0.3 ? 1 : 0 });
    time += (3 + Math.floor(random() * 7)) * 86_400_000;
  }
  return result.toReversed();
}

function scatteredDays(random: () => number, from: string, to: string, total: number): DaySpec[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const daysSeen = new Map<string, number>();
  for (let index = 0; index < total; index += 1) {
    const day = new Date(start + Math.floor(random() * ((end - start) / 86_400_000)) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    daysSeen.set(day, (daysSeen.get(day) ?? 0) + 1);
  }
  return [...daysSeen].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([day, count]) => ({ day, count }));
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

function europeOffset(day: string): number {
  const month = Number(day.slice(5, 7));
  return month >= 4 && month <= 10 ? 120 : 60;
}

function toUtc(local: string, offsetMinutes: number): number {
  return Date.parse(`${local}Z`) - offsetMinutes * 60_000;
}

function drawTimes(random: () => number, count: number, hours: readonly [number, number]): string[] {
  const [from, to] = hours;
  const seconds = new Set<number>();
  while (seconds.size < count) {
    seconds.add(Math.floor((from + random() * (to - from)) * 3600));
  }
  return [...seconds]
    .sort((a, b) => b - a)
    .map((value) => `${pad(Math.floor(value / 3600))}:${pad(Math.floor((value % 3600) / 60))}:${pad(value % 60)}`);
}

const GALLERY_INSTALLED = Date.parse("2026-10-03T18:20:00Z");

export function generateLibrary(language: MockLanguage): MockLibrary {
  const random = mulberry32(20261128);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!;
  const items: MockItem[] = [];
  const folders: MockFolder[] = [];
  const fileNumbers: Record<string, number> = { sony: 1204, fuji: 3310, phone: 4102 };
  // Each set's photos in turn, now and then one skipped, so that neighbours rarely repeat.
  const turn: Record<Theme, number> = { alps: 0, city: 2, forest: 4, sea: 1, trip: 3 };
  const nextPhoto = (theme: Theme): readonly [string, number] => {
    const list = PHOTOS[theme];
    turn[theme] = (turn[theme] + 1 + (random() < 0.3 ? 1 : 0)) % list.length;
    return list[turn[theme]]!;
  };

  const specs: FolderSpec[] = [
    ...FOLDERS,
    {
      library: 2,
      path: `${PICTURES}\\Camera Roll`,
      themes: ["city", "forest", "sea", "trip", "alps"],
      camera: "phone",
      place: { latitude: 47.37, longitude: 8.54, altitudeM: 410 },
      offset: "europe",
      days: cameraRollDays(random),
    },
    {
      library: 2,
      path: `${PICTURES}\\Screenshots`,
      themes: ["city", "trip", "sea", "forest"],
      camera: "none",
      place: null,
      offset: "europe",
      days: scatteredDays(random, "2024-03-01", "2026-11-20", 34),
    },
    {
      library: 2,
      path: `${PICTURES}\\Saved Pictures`,
      themes: ["alps", "forest", "sea"],
      camera: "none",
      place: null,
      offset: "europe",
      days: scatteredDays(random, "2023-02-01", "2026-09-30", 14),
    },
    {
      library: 3,
      path: `${VIDEOS}\\Captures`,
      themes: ["city", "trip", "sea"],
      camera: "none",
      place: null,
      offset: "europe",
      days: scatteredDays(random, "2025-01-10", "2026-11-18", 6).map((spec) => ({ ...spec, videos: spec.count })),
    },
  ];

  specs.forEach((spec, folderIndex) => {
    const folderId = folderIndex + 1;
    const separator = spec.path.lastIndexOf("\\");
    folders.push({
      id: folderId,
      libraryFolderId: spec.library,
      path: spec.path,
      parentPath: spec.path.slice(0, separator),
      name: spec.path.slice(separator + 1),
    });
    const isScreenshots = spec.path.endsWith("Screenshots");
    const isSaved = spec.path.endsWith("Saved Pictures");
    const isCaptures = spec.path.endsWith("Captures");

    for (const daySpec of spec.days) {
      const times = daySpec.times ?? drawTimes(random, daySpec.count, daySpec.hours ?? [8, 20]);
      const videoSlots = new Set<number>();
      const videoCount = Math.min(daySpec.videos ?? 0, times.length);
      while (videoSlots.size < videoCount) {
        videoSlots.add(daySpec.times ? Math.min(times.length - 1, 5) : Math.floor(random() * times.length));
      }
      times.forEach((time, slot) => {
        const id = items.length + 1;
        const theme = pick(spec.themes);
        const isVideo = videoSlots.has(slot);
        const offset = spec.offset === "europe" ? europeOffset(daySpec.day) : spec.offset;
        const takenLocal = `${daySpec.day}T${time}`;
        const takenUtc = toUtc(takenLocal, offset);
        const camera = spec.camera === "none" ? null : CAMERAS[spec.camera];

        let photo: string;
        let aspect: number;
        let clip: string | null = null;
        let durationMs = 0;
        if (isVideo) {
          const theClip = CLIPS[theme];
          photo = theClip.photo;
          aspect = theClip.aspect;
          clip = theme;
          durationMs = theClip.durationMs;
        } else if (isScreenshots) {
          const wide = PHOTOS[theme].filter(([, ratio]) => ratio > 1.7);
          [photo, aspect] = pick(wide.length > 0 ? wide : PHOTOS.city);
        } else {
          [photo, aspect] = nextPhoto(theme);
        }
        const isHero = daySpec.day === "2026-11-28" && time === "16:42:07";
        if (isHero) {
          photo = "hero-alps";
          aspect = 1.5;
        }

        let width: number;
        let height: number;
        if (isVideo) {
          width = 1920;
          height = Math.round(width / aspect);
        } else if (isScreenshots) {
          width = 2560;
          height = 1440;
        } else {
          const long = camera?.long ?? 2400;
          width = aspect >= 1 ? long : Math.round(long * aspect);
          height = aspect >= 1 ? Math.round(long / aspect) : long;
        }

        const cameraKey = spec.camera;
        const number = cameraKey === "none" ? 0 : (fileNumbers[cameraKey] = (fileNumbers[cameraKey] ?? 1000) + 1);
        let fileName: string;
        let format: string;
        let takenSource: TakenSource;
        let viewable = true;
        if (isCaptures) {
          fileName = `Recording ${daySpec.day} ${time.replaceAll(":", "")}.mp4`;
          format = "MP4";
          takenSource = "quickTimeCreationDate";
        } else if (isScreenshots) {
          fileName = `Screenshot ${daySpec.day} ${time.replaceAll(":", "")}.png`;
          format = "PNG";
          takenSource = "fileName";
        } else if (isSaved) {
          fileName = `${photo.replace("-", "_")}_${id}.jpg`;
          format = "JPEG";
          takenSource = "fileModified";
        } else if (cameraKey === "phone") {
          fileName = isVideo ? `IMG_${number}.MOV` : `IMG_${number}.HEIC`;
          format = isVideo ? "MOV" : "HEIC";
          takenSource = isVideo ? "quickTimeCreationDate" : "exifOriginal";
          viewable = isVideo;
        } else if (cameraKey === "fuji") {
          fileName = isVideo ? `DSCF${number}.MOV` : `DSCF${number}.JPG`;
          format = isVideo ? "MOV" : "JPEG";
          takenSource = isVideo ? "quickTimeMovieHeader" : number % 17 === 0 ? "exifDigitized" : "exifOriginal";
        } else {
          fileName = isVideo ? `C${pad(number % 100)}${number}.MP4` : `DSC0${number}.JPG`;
          format = isVideo ? "MP4" : "JPEG";
          takenSource = isVideo ? "quickTimeCreationDate" : "exifOriginal";
        }
        if (isHero) {
          fileName = "DSC04821.JPG";
        }

        const megapixels = (width * height) / 1_000_000;
        const sizeBytes = isVideo
          ? Math.round(durationMs * (2_800 + random() * 1_800))
          : Math.round(megapixels * (isScreenshots ? 180_000 : 380_000) * (0.8 + random() * 0.5));

        const exposure: CameraInfo | null = camera
          ? {
              make: camera.make,
              model: camera.model,
              lens: camera.lens,
              fNumber: cameraKey === "phone" ? 1.78 : pick([2.8, 4, 5.6, 8, 8, 11]),
              exposureTime: pick(["1/60", "1/125", "1/250", "1/250", "1/500", "1/1000", "1/2000"]),
              iso: pick([100, 100, 200, 400, 800, 1600, 3200]),
              focalLengthMm: cameraKey === "phone" ? 6.8 : pick([16, 24, 35, 35, 50, 70]),
            }
          : null;
        if (exposure && isVideo) {
          exposure.fNumber = null;
          exposure.exposureTime = null;
          exposure.iso = null;
        }
        if (isHero && exposure) {
          Object.assign(exposure, { fNumber: 8, exposureTime: "1/250", iso: 100, focalLengthMm: 35 });
        }

        const hasLocation = spec.place !== null && (isHero || random() < 0.85);
        const location: Location | null =
          hasLocation && spec.place
            ? isHero
              ? { ...spec.place }
              : {
                  latitude: Math.round((spec.place.latitude + (random() - 0.5) * 0.04) * 1e6) / 1e6,
                  longitude: Math.round((spec.place.longitude + (random() - 0.5) * 0.04) * 1e6) / 1e6,
                  altitudeM:
                    spec.place.altitudeM === null ? null : Math.round(spec.place.altitudeM + (random() - 0.5) * 120),
                }
            : null;

        const edited = !isHero && random() < 0.08;
        const modified = takenUtc + (edited ? Math.floor(random() * 40 + 1) * 86_400_000 : 2_000);
        const added = takenUtc < GALLERY_INSTALLED ? GALLERY_INSTALLED + id * 1_000 : takenUtc + 3_600_000 * 5;

        items.push({
          id,
          kind: isVideo ? "video" : "photo",
          fileName,
          folderId,
          photo,
          clip,
          aspect,
          width,
          height,
          durationMs,
          takenLocal,
          takenOffsetMinutes: isScreenshots || isSaved ? null : offset,
          takenSource,
          modifiedAt: new Date(modified).toISOString().replace(".000Z", "Z"),
          addedAt: new Date(Math.min(added, Date.parse("2026-11-28T17:30:00Z"))).toISOString().replace(".000Z", "Z"),
          sizeBytes: isHero ? 10_276_045 : sizeBytes,
          format,
          camera: exposure,
          location,
          viewable: isCaptures && slot === 0 && daySpec.day < "2025-06-01" ? false : viewable,
          stamp: Math.floor(random() * 1_000_000_000),
        });
      });
    }
  });

  return { libraryFolders: LIBRARY_FOLDERS, folders, items, ownAlbums: makeOwnAlbums(items, language, random) };
}

interface OwnAlbumSpec {
  names: Record<MockLanguage, string>;
  count: number;
  from: string;
  to: string;
  themes?: readonly string[];
  filter?: (item: MockItem) => boolean;
}

const OWN_ALBUMS: OwnAlbumSpec[] = [
  { names: { en: "Alps weekend", de: "Alpenwochenende", it: "Weekend sulle Alpi" }, count: 46, from: "2026-11-01", to: "2026-11-30" },
  {
    names: { en: "City lights", de: "Lichter der Stadt", it: "Luci della città" },
    count: 128,
    from: "2024-01-01",
    to: "2026-11-30",
    themes: ["city"],
  },
  {
    names: { en: "Seaside", de: "Am Meer", it: "Al mare" },
    count: 312,
    from: "2026-06-01",
    to: "2026-11-30",
    themes: ["sea"],
  },
  {
    names: { en: "Road trip west", de: "Roadtrip in den Westen", it: "Viaggio verso ovest" },
    count: 87,
    from: "2026-10-01",
    to: "2026-10-31",
    themes: ["trip"],
  },
  {
    names: { en: "Flowers", de: "Blumen", it: "Fiori" },
    count: 64,
    from: "2025-04-01",
    to: "2026-07-31",
    themes: ["forest"],
  },
  {
    names: { en: "Night sky", de: "Nachthimmel", it: "Cielo notturno" },
    count: 23,
    from: "2024-02-01",
    to: "2026-11-30",
    filter: (item) => Number(item.takenLocal.slice(11, 13)) >= 19,
  },
  { names: { en: "Best of 2026", de: "Das Beste aus 2026", it: "Il meglio del 2026" }, count: 58, from: "2026-01-01", to: "2026-11-30" },
  {
    names: { en: "Lavender fields", de: "Lavendelfelder", it: "Campi di lavanda" },
    count: 31,
    from: "2026-07-01",
    to: "2026-07-31",
  },
  {
    names: { en: "Autumn walks", de: "Herbstspaziergänge", it: "Passeggiate d’autunno" },
    count: 74,
    from: "2026-10-01",
    to: "2026-11-30",
    themes: ["forest", "trip"],
  },
  {
    names: { en: "Winter in the mountains", de: "Winter in den Bergen", it: "Inverno in montagna" },
    count: 102,
    from: "2025-12-01",
    to: "2026-02-28",
  },
  { names: { en: "Desert", de: "Wüste", it: "Deserto" }, count: 40, from: "2026-03-01", to: "2026-03-31" },
  {
    names: { en: "Wallpapers", de: "Hintergrundbilder", it: "Sfondi" },
    count: 19,
    from: "2023-01-01",
    to: "2026-11-30",
    filter: (item) => item.aspect > 1.7 && item.kind === "photo",
  },
];

function makeOwnAlbums(items: readonly MockItem[], language: MockLanguage, random: () => number): MockOwnAlbum[] {
  const changedBase = Date.parse("2026-11-28T17:05:00Z");
  return OWN_ALBUMS.map((spec, index) => {
    const candidates = items.filter((item) => {
      const day = item.takenLocal.slice(0, 10);
      if (day < spec.from || day > spec.to) {
        return false;
      }
      if (spec.themes && !spec.themes.some((theme) => item.photo.startsWith(theme) || item.clip === theme)) {
        return false;
      }
      return spec.filter ? spec.filter(item) : true;
    });
    for (let at = candidates.length - 1; at > 0; at -= 1) {
      const other = Math.floor(random() * (at + 1));
      [candidates[at], candidates[other]] = [candidates[other]!, candidates[at]!];
    }
    const chosen = candidates.slice(0, spec.count).sort((a, b) => (a.takenLocal < b.takenLocal ? 1 : -1));
    return {
      id: index + 1,
      name: spec.names[language],
      itemIds: chosen.map((item) => item.id),
      changedAt: new Date(changedBase - index * index * 3_600_000 * 7).toISOString().replace(".000Z", "Z"),
    };
  });
}
