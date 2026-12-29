// What will be taken from the video: at which times, and how much room it needs.

/** Images per second. */
export const RATES = [1 / 30, 1 / 10, 1 / 5, 1 / 3, 1 / 2, 1, 2, 3, 5, 10];
/** The longest side, in pixels. 0 keeps the size of the video. */
export const SIZES = [540, 720, 1080, 0];
export type Format = "jpeg" | "png";
export interface Plan {
  start: number;
  end: number;
  rate: number;
  size: number;
  format: Format;
}
/** A phone keeps them all in memory. */
export const MOST = { images: 600, bytes: 400e6 };

export function timesOf({ start, end, rate }: Pick<Plan, "start" | "end" | "rate">): number[] {
  const count = Math.max(0, Math.ceil((end - start) * rate - 1e-6));
  return Array.from({ length: count }, (_, i) => Math.round((start + i / rate) * 1000) / 1000);
}
export function fit(width: number, height: number, size: number) {
  const k = size ? Math.min(1, size / Math.max(width, height)) : 1;
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}
/** A rough weight, from ordinary filmed pictures. */
export function weightOf(count: number, width: number, height: number, { size, format }: Pick<Plan, "size" | "format">) {
  const image = fit(width, height, size);
  return count * image.width * image.height * (format === "png" ? 1.5 : 0.14);
}
export const tooMuch = (count: number, bytes: number) => count > MOST.images || bytes > MOST.bytes;

/** Digits only, because the number keypad of a phone has no colon: 130 is 1:30. A pasted 1:30 works too. */
const digits = (text: string) => text.replace(/\D/g, "").slice(0, 6);
export function secondsOf(text: string): number | undefined {
  const d = digits(text);
  return d ? Number(d.slice(-2)) + 60 * Number(d.slice(-4, -2)) + 3600 * Number(d.slice(0, -4)) : undefined;
}
export function typed(text: string): string {
  const d = digits(text).replace(/^0+(?=\d)/, "");
  if (!d) return "";
  const p = d.padStart(3, "0");
  return p.length > 4 ? `${p.slice(0, -4)}:${p.slice(-4, -2)}:${p.slice(-2)}` : `${p.slice(0, -2)}:${p.slice(-2)}`;
}

/** 1:05, or 1:05,25 when the hundredths matter. */
export function clock(seconds: number, fine = false): string {
  const all = Math.round(seconds * 100);
  const s = Math.floor(all / 100);
  const [h, m, r] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), String(s % 60).padStart(2, "0")];
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${r}${fine && all % 100 ? `,${String(all % 100).padStart(2, "0")}` : ""}`;
}
/** Sorts by time in any file manager: 0007_1m05s25.jpg */
export function fileName(i: number, t: number, format: Format): string {
  const all = Math.round(t * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(i + 1).padStart(4, "0")}_${Math.floor(all / 6000)}m${two(Math.floor(all / 100) % 60)}s${two(all % 100)}.${format === "png" ? "png" : "jpg"}`;
}
