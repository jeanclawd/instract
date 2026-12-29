// ffmpeg, in a worker of this page. It takes the sound out for the transcription, and the images when the
// browser cannot read the video itself.
import { FFFSType, FFmpeg } from "@ffmpeg/ffmpeg";
import { Trouble } from "./trouble";
import { fit, type Plan } from "./plan";

let loading: Promise<FFmpeg> | undefined;
let logs: string[] = [];

async function load(): Promise<FFmpeg> {
  const f = new FFmpeg();
  f.on("log", ({ message }) => logs.push(message));
  try {
    await f.load({ coreURL: new URL(`${__FFMPEG__}ffmpeg-core.js`, location.origin).href, wasmURL: new URL(`${__FFMPEG__}ffmpeg-core.wasm`, location.origin).href });
  } catch (err) {
    f.terminate();
    throw new Trouble("engine", String(err));
  }
  await f.createDir("/in");
  return f;
}
/** Runs a job on the file, which is read from the disk as needed. Stopping ends the worker. */
async function on<T>(file: Blob, signal: AbortSignal, job: (f: FFmpeg) => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const stopped = Promise.withResolvers<never>();
  const stop = () => {
    void loading?.then((f) => f.terminate()).catch(() => {});
    loading = undefined;
    stopped.reject(signal.reason);
  };
  signal.addEventListener("abort", stop, { once: true });
  const work = async () => {
    const f = await (loading ??= load().catch((err) => ((loading = undefined), Promise.reject(err))));
    signal.throwIfAborted();
    await f.mount(FFFSType.WORKERFS, { blobs: [{ name: "video", data: file }] }, "/in");
    try {
      return await job(f);
    } finally {
      if (!signal.aborted) await f.unmount("/in").catch(() => {});
    }
  };
  try {
    return await Promise.race([work(), stopped.promise]);
  } catch (err) {
    signal.throwIfAborted();
    throw err instanceof Trouble ? err : new Trouble("damaged", String(err));
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
async function run(f: FFmpeg, args: string[]) {
  logs = [];
  return f.exec(["-hide_banner", "-nostdin", ...args]);
}
const said = () => logs.slice(-4).join("\n");

export interface Probe {
  duration: number;
  width: number;
  height: number;
  codec: string;
}
/** For a video that the browser cannot show. */
export const probe = (file: Blob, signal: AbortSignal) =>
  on(file, signal, async (f): Promise<Probe> => {
    logs = [];
    await f.ffprobe(["-v", "error", "-show_entries", "format=duration:stream=codec_type,codec_name,width,height,duration:stream_side_data=rotation", "-of", "json", "/in/video", "-o", "/probe.json"]);
    const text = await f.readFile("/probe.json", "utf8").catch(() => "{}");
    const { streams = [], format } = JSON.parse(String(text)) as { streams?: any[]; format?: { duration?: string } };
    if (!streams.length) throw new Trouble("damaged", said());
    const video = streams.find((s) => s.codec_type === "video" && s.width);
    if (!video) throw new Trouble("no-video");
    const turned = (video.side_data_list ?? []).some((s: any) => Math.abs(s.rotation ?? 0) % 180 === 90);
    const [width, height] = turned ? [video.height, video.width] : [video.width, video.height];
    const duration = Number(format?.duration ?? video.duration);
    if (!(duration > 0)) throw new Trouble("damaged");
    return { duration, width, height, codec: video.codec_name };
  });

/** Gives each image as soon as it is ready. An image that the video does not have is left out. */
export const framesByFfmpeg = (file: Blob, from: Pick<Probe, "width" | "height">, times: number[], plan: Plan, signal: AbortSignal, give: (t: number, image: Blob) => Promise<void>) =>
  on(file, signal, async (f) => {
    const { width, height } = fit(from.width, from.height, plan.size);
    const [ext, type] = plan.format === "png" ? ["png", "image/png"] : ["jpg", "image/jpeg"];
    const quality = plan.format === "png" ? [] : ["-q:v", "3"];
    // Far apart, jumping to each one is faster than reading all that is between.
    const step = plan.rate <= 1 / 5 ? 1 : Math.max(5, Math.ceil(plan.rate * 4));
    let found = 0;
    for (let i = 0; i < times.length; i += step) {
      const some = times.slice(i, i + step);
      // round=up: the picture on the screen at that time, as a player would show it.
      const rate = step > 1 ? `fps=${plan.rate}:start_time=0:round=up,` : "";
      const code = await run(f, ["-ss", String(some[0]), "-i", "/in/video", "-an", "-sn", "-vf", `${rate}scale=${width}:${height}`, "-frames:v", String(some.length), ...quality, "-y", `/image%03d.${ext}`]);
      for (const [n, t] of some.entries()) {
        const path = `/image${String(n + 1).padStart(3, "0")}.${ext}`;
        const data = await f.readFile(path).catch(() => undefined);
        if (!data?.length) break;
        await f.deleteFile(path);
        found++;
        await give(t, new Blob([data as Uint8Array<ArrayBuffer>], { type }));
      }
      if (code && !found) throw new Trouble(/decoder|not supported|unsupported|not implemented/i.test(logs.join("\n")) ? "codec" : "damaged", said());
    }
    if (!found) throw new Trouble("damaged", said());
  });

/** The sound of the part that was chosen, small enough to send: one channel, 48 kbit/s. */
export const soundOf = (file: Blob, { start, end }: Pick<Plan, "start" | "end">, signal: AbortSignal) =>
  on(file, signal, async (f) => {
    const code = await run(f, ["-ss", String(start), "-i", "/in/video", "-t", String(end - start), "-vn", "-sn", "-ac", "1", "-ar", "16000", "-b:a", "48k", "-y", "/sound.mp3"]);
    const all = logs.join("\n");
    if (/Input #0/.test(all) && !/Stream #0.*Audio:/.test(all)) throw new Trouble("no-sound");
    const data = code ? undefined : await f.readFile("/sound.mp3").catch(() => undefined);
    if (!data?.length) throw new Trouble("damaged", said());
    await f.deleteFile("/sound.mp3");
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" });
  });
