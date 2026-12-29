// What the app holds and does. The screens in app.tsx only show it.
import { batch, computed, signal } from "@preact/signals";
import { connection, finishSignIn, signIn as leave } from "./connect";
import { framesByFfmpeg, soundOf } from "./ffmpeg";
import { indexOf, plainText } from "./folder";
import { forget, keep, kept } from "./keep";
import { fileName, type Plan, RATES, timesOf, tooMuch, weightOf } from "./plan";
import { type Mark, markOf, repeats } from "./similar";
import { t } from "./text";
import { LONGEST, type Said, transcribe as send } from "./transcribe";
import { Trouble } from "./trouble";
import { framesByBrowser, type Info, inspect } from "./video";
import { zip } from "./zip";

export interface Picture {
  t: number;
  data: Blob;
  mark: Mark;
}
/** What the images came from. */
interface Source {
  name: string;
  info: Info;
  plan: Plan;
}
export const screen = signal<"start" | "setup" | "working" | "results">("start");
export const file = signal<File | null>(null);
export const info = signal<Info | null>(null);
export const reading = signal<"" | "browser" | "ffmpeg">("");
export const plan = signal<Plan>({ start: 0, end: 0, rate: 1 / 2, size: 1080, format: "jpeg" });
export const notice = signal<{ text: string; detail?: string; bad?: boolean } | null>(null);
export const linkShared = signal(false);
export const progress = signal<{ done: number; all: number; last?: Blob }>({ done: 0, all: 0 });

export const source = signal<Source | null>(null);
export const pictures = signal<Picture[]>([]);
export const chosen = signal<ReadonlySet<Picture>>(new Set());
export const deleted = signal<Picture[]>([]);
/** Undefined: all are shown. */
export const threshold = signal<number | undefined>(undefined);
export const said = signal<Said[] | null>(null);
/** Whether ffmpeg is on the device already. */
export const engineReady = signal(false);
const lookForEngine = async () => void (engineReady.value = !!(await caches.match(`${__FFMPEG__}ffmpeg-core.wasm`).catch(() => undefined)));
export const hearing = signal<"" | "sound" | "words">("");

const similar = computed(() => (threshold.value === undefined ? [] : repeats(pictures.value.map((p) => p.mark), threshold.value)));
export const shown = computed(() => pictures.value.filter((_, i) => !similar.value[i]));
export const aside = computed(() => pictures.value.length - shown.value.length);
/** The chosen ones, or all when none is. */
export const picked = computed(() => {
  const some = shown.value.filter((p) => chosen.value.has(p));
  return some.length ? some : shown.value;
});
export const nChosen = computed(() => shown.value.filter((p) => chosen.value.has(p)).length);

export const times = computed(() => timesOf(plan.value));
export const weight = computed(() => (info.value ? weightOf(times.value.length, info.value.width, info.value.height, plan.value) : 0));
export const over = computed(() => tooMuch(times.value.length, weight.value));
/** The fastest rate that fits, when this one does not. */
export const fitting = computed(() => {
  const i = info.value;
  if (!i || !over.value) return;
  return RATES.findLast((rate) => {
    const n = timesOf({ ...plan.value, rate }).length;
    return rate < plan.value.rate && !tooMuch(n, weightOf(n, i.width, i.height, plan.value));
  });
});

const tell = (err: unknown) => {
  const e = err instanceof Trouble ? err : new Trouble("damaged", String(err));
  notice.value = { text: t.trouble[e.kind], detail: e.detail, bad: true };
};
let job: AbortController | undefined;
export const cancel = () => job?.abort(new DOMException("cancelled", "AbortError"));
/** One job at a time. A new one stops the one before. */
function begin() {
  cancel();
  notice.value = null;
  return (job = new AbortController()).signal;
}

export async function choose(f: File) {
  const stop = begin();
  linkShared.value = false;
  reading.value = "browser";
  try {
    const i = await inspect(f, stop, () => (reading.value = "ffmpeg"));
    stop.throwIfAborted();
    batch(() => {
      file.value = f;
      info.value = i;
      plan.value = { ...plan.value, start: 0, end: i.duration };
      screen.value = "setup";
    });
  } catch (err) {
    if (!stop.aborted) tell(err);
  } finally {
    if (job?.signal === stop) reading.value = "";
  }
}

export async function extract() {
  const f = file.value!;
  const i = info.value!;
  const p = plan.value;
  const all = times.value;
  const stop = begin();
  const found: Picture[] = [];
  const add = (time: number, data: Blob, mark: Mark) => {
    found.push({ t: time, data, mark });
    progress.value = { done: found.length, all: all.length, last: data };
  };
  progress.value = { done: 0, all: all.length };
  screen.value = "working";
  const awake = await navigator.wakeLock?.request("screen").catch(() => undefined);
  try {
    if (i.by === "browser") await framesByBrowser(f, all, p, stop, async (time, data, canvas) => add(time, data, markOf(canvas)));
    else
      await framesByFfmpeg(f, i, all, p, stop, async (time, data) => {
        const picture = await createImageBitmap(data);
        add(time, data, markOf(picture));
        picture.close();
      });
    stop.throwIfAborted();
    batch(() => {
      source.value = { name: f.name, info: i, plan: p };
      pictures.value = found;
      chosen.value = new Set();
      deleted.value = [];
      said.value = null;
      threshold.value = undefined;
      screen.value = "results";
    });
    void save(true);
  } catch (err) {
    // Another video took its place: its own job says what happens now.
    if (job?.signal !== stop) return;
    screen.value = "setup";
    if (stop.aborted) notice.value = { text: t.cancelled };
    else tell(err);
  } finally {
    void awake?.release();
  }
}

/** A larger video is not copied: a phone has little room. */
const KEEP_VIDEO = 300e6;
let saving: Promise<void> = Promise.resolve();
const save = (withVideo = false) =>
  (saving = saving.then(async () => {
    if (!source.value) return;
    if (!(await keep("results", { source: source.value, pictures: pictures.value, said: said.value, threshold: threshold.value }))) notice.value = { text: t.notKept, bad: true };
    else if (withVideo) await keep("video", file.value && file.value.size <= KEEP_VIDEO ? file.value : undefined);
  }));

export function toggle(p: Picture) {
  const next = new Set(chosen.value);
  if (!next.delete(p)) next.add(p);
  chosen.value = next;
}
export const chooseAll = () => (chosen.value = nChosen.value === shown.value.length ? new Set() : new Set(shown.value));
export function remove(some: Picture[]) {
  const gone = new Set(some);
  batch(() => {
    deleted.value = some;
    pictures.value = pictures.value.filter((p) => !gone.has(p));
    chosen.value = new Set([...chosen.value].filter((p) => !gone.has(p)));
  });
  void save();
}
export function undo() {
  batch(() => {
    pictures.value = [...pictures.value, ...deleted.value].sort((a, b) => a.t - b.t);
    deleted.value = [];
  });
  void save();
}
export function setThreshold(x: number | undefined) {
  threshold.value = x;
  void save();
}

export async function transcribe() {
  const c = connection.value!;
  const s = source.value!;
  const f = file.value;
  if (!f) return void (notice.value = { text: t.needVideo, bad: true });
  const stop = begin();
  try {
    if ((s.plan.end - s.plan.start) / 60 > LONGEST[c.provider]) throw new Trouble("long");
    hearing.value = "sound";
    const sound = await soundOf(f, s.plan, stop);
    hearing.value = "words";
    const words = await send(c, sound, s.plan.start, stop);
    stop.throwIfAborted();
    said.value = words;
    void save();
  } catch (err) {
    if (!stop.aborted) tell(err);
  } finally {
    if (job?.signal === stop) hearing.value = "";
    void lookForEngine();
  }
}
export async function signIn() {
  // This leaves the page: the work must be on the device first.
  await saving;
  await leave();
}

export function saveFile(data: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
const base = () => (source.value!.name.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim() || "video").slice(0, 80);
/** The number follows the place of the image in the whole video, whatever is chosen. */
const named = (some: Picture[]) => some.map((p) => ({ ...p, name: fileName(shown.value.indexOf(p), p.t, source.value!.plan.format) }));
export async function download(some: Picture[]) {
  const files = named(some);
  if (files.length === 1) saveFile(files[0]!.data, files[0]!.name);
  else saveFile(await zip(files), `${base()}.zip`);
}
export async function downloadFolder() {
  const files = named(picked.value);
  const s = source.value!;
  const index = indexOf({ name: s.name, duration: s.info.duration, plan: s.plan, images: files, said: said.value, similar: aside.value > 0 });
  const text = (x: string, type: string) => new Blob([x], { type });
  saveFile(
    await zip([
      { name: "index.md", data: text(index, "text/markdown") },
      ...(said.value?.length ? [{ name: "texte.txt", data: text(plainText(said.value), "text/plain") }] : []),
      ...files.map((f) => ({ name: `images/${f.name}`, data: f.data })),
    ]),
    `${base()} - dossier.zip`,
  );
}
const asFiles = (some: Picture[]) => named(some).map((f) => new File([f.data], f.name, { type: f.data.type }));
export const canShare = typeof navigator.share === "function" && !!navigator.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] });
export const MOST_SHARED = 10;
export async function share(some: Picture[]) {
  if (some.length > MOST_SHARED) return void (notice.value = { text: t.tooManyToShare });
  try {
    await navigator.share({ files: asFiles(some) });
  } catch (err) {
    if ((err as Error).name !== "AbortError") notice.value = { text: t.shareFailedHere, bad: true };
  }
}

export async function fresh() {
  cancel();
  await saving;
  await forget();
  batch(() => {
    file.value = info.value = source.value = said.value = notice.value = null;
    pictures.value = deleted.value = [];
    chosen.value = new Set();
    threshold.value = undefined;
    hearing.value = "";
    screen.value = "start";
  });
}

/** What Android's Share menu gave to the service worker. */
async function received(): Promise<File | "link" | undefined> {
  const what = new URLSearchParams(location.search).get("share");
  if (!what) return;
  history.replaceState(null, "", import.meta.env.BASE_URL);
  if (what === "link") return "link";
  const cache = await caches.open("instract-shared");
  const res = await cache.match(`${import.meta.env.BASE_URL}shared`);
  await cache.delete(`${import.meta.env.BASE_URL}shared`);
  if (!res) {
    notice.value = { text: t.shareFailed, bad: true };
    return;
  }
  const data = await res.blob();
  return new File([data], decodeURIComponent(res.headers.get("x-name") ?? "video.mp4"), { type: data.type });
}
export async function start() {
  void lookForEngine();
  const back = await finishSignIn();
  const shared = await received();
  if (shared instanceof File) {
    await forget();
    return void choose(shared);
  }
  const work = await kept<{ source: Source; pictures: Picture[]; said: Said[] | null; threshold?: number }>("results");
  if (work) {
    const video = await kept<File>("video");
    batch(() => {
      source.value = work.source;
      plan.value = work.source.plan;
      info.value = work.source.info;
      pictures.value = work.pictures;
      said.value = work.said;
      threshold.value = work.threshold;
      file.value = video ?? null;
      screen.value = "results";
    });
  }
  if (shared === "link") batch(() => ((linkShared.value = true), (screen.value = "start")));
  if (back !== "none") notice.value = { text: t.signedIn[back], bad: back !== "ok" };
}
