import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { providerOf } from "../../src/connect";
import { indexOf, plainText } from "../../src/folder";
import { clock, fileName, fit, MOST, secondsOf, timesOf, tooMuch, typed } from "../../src/plan";
import { difference, repeats } from "../../src/similar";
import { during, momentsOf } from "../../src/transcribe";
import { zip } from "../../src/zip";

test("takes images from the start, and none at the end or after", () => {
  expect(timesOf({ start: 0, end: 10, rate: 0.5 })).toEqual([0, 2, 4, 6, 8]);
  expect(timesOf({ start: 1.5, end: 3, rate: 2 })).toEqual([1.5, 2, 2.5]);
  expect(timesOf({ start: 0, end: 1, rate: 3 })).toEqual([0, 0.333, 0.667]);
  expect(timesOf({ start: 0, end: 0.4, rate: 1 / 30 })).toEqual([0]);
  expect(timesOf({ start: 5, end: 5, rate: 1 })).toEqual([]);
  expect(timesOf({ start: 6, end: 5, rate: 1 })).toEqual([]);
});
test("reads times typed with digits only", () => {
  expect(["130", "1:30", "90", "", "10000"].map(secondsOf)).toEqual([90, 90, 90, undefined, 3600]);
  expect(["1", "13", "130", "0130", "12345", "abc"].map(typed)).toEqual(["0:01", "0:13", "1:30", "1:30", "1:23:45", ""]);
  // As the field does: one digit after the other, on what is already there.
  expect([..."1305"].reduce((text, d) => typed(text + d), "")).toBe("13:05");
});
test("writes times and names", () => {
  expect([clock(0), clock(65.4), clock(3725), clock(65.25, true), clock(2, true), clock(59.999, true)]).toEqual(["0:00", "1:05", "1:02:05", "1:05,25", "0:02", "1:00"]);
  expect(fileName(6, 65.25, "jpeg")).toBe("0007_1m05s25.jpg");
  expect(fileName(0, 59.999, "png")).toBe("0001_1m00s00.png");
});
test("never makes an image larger, and stops before the memory is full", () => {
  expect(fit(1080, 1920, 720)).toEqual({ width: 405, height: 720 });
  expect(fit(320, 180, 720)).toEqual({ width: 320, height: 180 });
  expect(fit(1080, 1920, 0)).toEqual({ width: 1080, height: 1920 });
  expect([tooMuch(MOST.images, 1), tooMuch(MOST.images + 1, 1), tooMuch(1, MOST.bytes + 1)]).toEqual([false, true, true]);
});

test("a new caption counts as a change, noise does not", () => {
  const still = new Uint8Array(1024).fill(100);
  const noisy = still.map((x, i) => x + (i % 3));
  const caption = still.map((x, i) => (i >= 800 && i < 850 ? 250 : x));
  expect(difference(still, still)).toBe(0);
  expect(difference(still, noisy)).toBeLessThan(1);
  expect(difference(still, caption)).toBeGreaterThan(40);
  expect(repeats([still, noisy, caption, caption, still], 8)).toEqual([false, true, false, true, false]);
});
test("compares with the last image that was kept, so that a slow change is not lost", () => {
  const slow = Array.from({ length: 10 }, (_, i) => new Uint8Array(1024).fill(i * 10));
  expect(repeats(slow, 8).filter((x) => !x).length).toBe(4);
});

test("other programs can open the ZIP", async () => {
  const at = join(mkdtempSync(join(tmpdir(), "instract-")), "a.zip");
  const file = await zip([{ name: "index.md", data: new Blob(["# Été"]) }, { name: "images/0001_0m00s00.jpg", data: new Blob([new Uint8Array(5000).map((_, i) => i)]) }, { name: "vidéo.txt", data: new Blob([]) }]);
  writeFileSync(at, new Uint8Array(await file.arrayBuffer()));
  const out = execFileSync("python3", ["-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip());[print(i.filename,i.file_size,i.date_time[0]) for i in z.infolist()];print(z.read('index.md').decode())", at], { encoding: "utf8" });
  const year = new Date().getFullYear();
  expect(out.trim().split("\n")).toEqual(["None", `index.md 7 ${year}`, `images/0001_0m00s00.jpg 5000 ${year}`, `vidéo.txt 0 ${year}`, "# Été"]);
});

test("cuts words into short moments, by voice", () => {
  const words = (voice: string, start: number, text: string) => text.split(" ").map((word, i) => ({ word, start: start + i / 2, end: start + i / 2 + 0.4, speaker: voice }));
  const said = momentsOf({ words: [...words("a", 0, "Bonjour à tous. Voici la recette du jour, en trois étapes."), ...words("b", 6, "Merci !")] });
  expect(said.map((s) => [s.start, s.voice, s.text])).toEqual([[0, "a", "Bonjour à tous. Voici la recette du jour, en trois étapes."], [6, "b", "Merci !"]]);
  expect(momentsOf({ segments: [{ text: "Un.", start: 0, end: 1 }, { text: "Deux.", start: 9, end: 10 }] }).length).toBe(2);
  expect(momentsOf({ text: "Sans temps." })).toEqual([{ start: 0, end: 0, voice: "", text: "Sans temps." }]);
  expect(momentsOf({})).toEqual([]);
});
const said = [{ start: 0.5, end: 1, voice: "a", text: "Avant" }, { start: 2.5, end: 3, voice: "a", text: "Pendant" }, { start: 9, end: 10, voice: "b", text: "Après" }];
test("gives each word to one image", () => {
  const times = [2, 4, 6];
  expect(times.map((_, i) => during(said, times, i).map((s) => s.text))).toEqual([["Avant", "Pendant"], [], ["Après"]]);
});
test("the index ties images and words, and stays plain text", () => {
  const plan = { start: 0, end: 10, rate: 0.5, size: 720, format: "jpeg" as const };
  const index = indexOf({ name: "recette_1.mp4", duration: 10, plan, images: [{ t: 0, name: "0001_0m00s00.jpg" }, { t: 2, name: "0002_0m02s00.jpg" }], said: [...said, { start: 3, end: 4, voice: "b", text: "# titre\n<img src=x> [lien](http://x)" }], similar: true });
  expect(index).toContain("# recette\\_1.mp4");
  expect(index).toContain("### 0:02\n\n![0:02](images/0002_0m02s00.jpg)\n\n> **Voix 1** : Pendant");
  expect(index).toContain("\\# titre \\<img src=x\\> \\[lien\\](http://x)");
  expect(index).not.toMatch(/[^\\]<img|\n# titre/);
  expect(plainText(said)).toBe("[0:00] Voix 1 : Avant\n[0:02] Voix 1 : Pendant\n[0:09] Voix 2 : Après\n");
});
test("knows whose key it is", () => {
  expect([providerOf("sk-or-v1-x"), providerOf("sk-proj-x"), providerOf("hello")]).toEqual(["openrouter", "openai", undefined]);
});
