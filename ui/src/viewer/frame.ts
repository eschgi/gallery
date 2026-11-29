// A video's frame as a JPEG, for saving it as a photo: drawn at the video's own size from an element of its own, which
// asks for the file the way the canvas may be read (CORS), so that the video on the screen plays as it always does.

const TIMEOUT_MS = 15_000;

function once(video: HTMLVideoElement, event: "loadeddata" | "seeked"): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`no ${event} in time`));
    }, TIMEOUT_MS);
    const done = () => {
      cleanup();
      resolve();
    };
    const failed = () => {
      cleanup();
      reject(new Error("the video could not be read"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener("error", failed);
    };
    video.addEventListener(event, done);
    video.addEventListener("error", failed);
  });
}

/** The frame at `seconds` into the video at `source`, as a JPEG. */
export async function captureFrame(source: string, seconds: number): Promise<Uint8Array> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.preload = "auto";
  const loaded = once(video, "loadeddata");
  video.src = source;
  try {
    await loaded;
    const seeked = once(video, "seeked");
    video.currentTime = seconds;
    await seeked;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context || canvas.width === 0) {
      throw new Error("the frame could not be drawn");
    }
    context.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) {
      throw new Error("the frame could not be made a JPEG");
    }
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
