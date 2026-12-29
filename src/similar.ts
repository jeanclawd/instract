// Finds images that show nearly the same thing.

const SIDE = 32;
/** The most different cells count: a new caption changes little of the picture, and all of its meaning. */
const CELLS = 51;

export type Mark = Uint8Array;

/** A tiny grey copy of the picture. */
export function markOf(source: CanvasImageSource): Mark {
  const canvas = new OffscreenCanvas(SIDE, SIDE);
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingQuality = "high";
  c.drawImage(source, 0, 0, SIDE, SIDE);
  const { data } = c.getImageData(0, 0, SIDE, SIDE);
  return Uint8Array.from({ length: SIDE * SIDE }, (_, i) => 0.299 * data[4 * i]! + 0.587 * data[4 * i + 1]! + 0.114 * data[4 * i + 2]!);
}
/** 0: the same. 100: black against white. */
export function difference(a: Mark, b: Mark): number {
  const most = a.map((x, i) => Math.abs(x - b[i]!)).sort().subarray(-CELLS);
  return (most.reduce((sum, x) => sum + x, 0) / most.length / 255) * 100;
}
/** For each image, whether it repeats the last one that was kept. */
export function repeats(marks: Mark[], threshold: number): boolean[] {
  let last: Mark | undefined;
  return marks.map((m) => {
    if (last && difference(last, m) < threshold) return true;
    last = m;
    return false;
  });
}
