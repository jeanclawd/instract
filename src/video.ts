// Reads the video with the browser's own player: it uses the decoder of the phone, which is much faster
// than ffmpeg, and it does not load the file into memory.
import { probe } from "./ffmpeg";
import { fit, type Plan } from "./plan";
import { Trouble } from "./trouble";

export interface Info {
  duration: number;
  width: number;
  height: number;
  /** Who reads the images. */
  by: "browser" | "ffmpeg";
  codec?: string;
}

const event = (v: HTMLVideoElement, name: string, ms: number) =>
  new Promise<void>((ok, fail) => {
    const end = (what: () => void) => () => {
      clearTimeout(timer);
      v.removeEventListener(name, good);
      v.removeEventListener("error", bad);
      what();
    };
    const good = end(ok);
    const bad = end(() => fail(new Trouble("codec", v.error?.message)));
    const timer = setTimeout(end(() => fail(new Trouble("stuck"))), ms);
    v.addEventListener(name, good);
    v.addEventListener("error", bad);
  });

async function player(file: Blob): Promise<HTMLVideoElement> {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  const ready = event(v, "loadeddata", 15_000);
  v.src = URL.createObjectURL(file);
  try {
    // An iPhone loads nothing before it plays.
    v.play().then(() => v.pause(), () => {});
    await ready;
    v.pause();
    if (!v.videoWidth) throw new Trouble("codec");
    // Some recorders do not write the length: going past the end finds it.
    if (!Number.isFinite(v.duration)) {
      const known = event(v, "durationchange", 15_000);
      v.currentTime = 1e9;
      await known;
    }
    return v;
  } catch (err) {
    close(v);
    throw err;
  }
}
function close(v: HTMLVideoElement) {
  URL.revokeObjectURL(v.src);
  v.removeAttribute("src");
  v.load();
}

/** ?moteur=ffmpeg leaves the browser's player out, to compare. */
const forced = () => new URLSearchParams(location.search).get("moteur") === "ffmpeg";

export async function inspect(file: Blob, signal: AbortSignal, slower: () => void): Promise<Info> {
  if (!forced())
    try {
      const v = await player(file);
      const info: Info = { duration: v.duration, width: v.videoWidth, height: v.videoHeight, by: "browser" };
      close(v);
      return info;
    } catch {
      signal.throwIfAborted();
    }
  slower();
  return { ...(await probe(file, signal)), by: "ffmpeg" };
}

export async function framesByBrowser(file: Blob, times: number[], plan: Plan, signal: AbortSignal, give: (t: number, image: Blob, canvas: HTMLCanvasElement) => Promise<void>) {
  const v = await player(file);
  try {
    const canvas = document.createElement("canvas");
    Object.assign(canvas, fit(v.videoWidth, v.videoHeight, plan.size));
    const c = canvas.getContext("2d", { alpha: false })!;
    c.imageSmoothingQuality = "high";
    for (const t of times) {
      signal.throwIfAborted();
      const there = event(v, "seeked", 20_000);
      // Just after the time, or rounding may give the picture before.
      v.currentTime = Math.min(t + 0.001, v.duration);
      await there;
      c.drawImage(v, 0, 0, canvas.width, canvas.height);
      const image = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, `image/${plan.format}`, 0.88));
      if (!image) throw new Trouble("stuck");
      signal.throwIfAborted();
      await give(t, image, canvas);
    }
  } finally {
    close(v);
  }
}
