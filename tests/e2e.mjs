// The built app in Chrome, under the policy of netlify.toml. The providers are stand-ins: nothing leaves this machine.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { videos } from "./videos.mjs";

const PORT = 4399;
/** Without its last slash. INSTRACT_BASE=/instract/ tests the app under a path, as it was built. */
const URL_ = `http://127.0.0.1:${PORT}${(process.env.INSTRACT_BASE ?? "/").slice(0, -1)}`;
const V = videos();
const SHOTS = "tests/shots";
mkdirSync(SHOTS, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), "instract-"));
let server = await preview({ preview: { host: "127.0.0.1", port: PORT, strictPort: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });

const KEY = "sk-or-v1-stand-in";
const WORDS = { text: "x", words: [["Bonjour,", 0.2, "a"], ["voici", 0.6, "a"], ["la", 0.9, "a"], ["recette.", 1.1, "a"], ["Merci", 7, "b"], ["chef !", 7.4, "b"]].map(([word, start, speaker]) => ({ word, start, end: start + 0.3, speaker })) };
/** A new visitor. All that goes outside our address is written down. */
async function visitor({ width = 390, height = 844, answer = () => ({ json: WORDS }) } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: "fr-FR", acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"], deviceScaleFactor: 1 });
  const out = [];
  const wrong = [];
  await context.route((u) => u.origin !== new URL(URL_).origin, async (route) => {
    const r = route.request();
    out.push({ url: r.url(), method: r.method(), headers: r.headers(), body: r.postDataBuffer() });
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (r.url().startsWith("https://openrouter.ai/auth?")) return route.fulfill({ contentType: "text/html", body: "<title>stand-in</title>" });
    if (r.url().endsWith("/auth/keys")) return route.fulfill({ headers, json: { key: KEY } });
    if (r.url().endsWith("/audio/transcriptions")) return route.fulfill({ headers, ...answer(r) });
    if (/\/(key|models)$/.test(r.url())) return route.fulfill({ headers, status: r.headers().authorization?.includes("bad") ? 401 : 200, json: {} });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => wrong.push(e.message));
  page.on("console", (m) => /Content.Security.Policy/i.test(m.text()) && wrong.push(m.text()));
  await page.goto(`${URL_}/`);
  const b = (name) => page.getByRole("button", { name });
  return {
    page, context, out, wrong, b,
    open: async (name) => {
      await page.locator("input[type=file]").setInputFiles(`${V}/${name}`);
    },
    rate: (i) => page.getByLabel("Rythme").fill(String(i)),
    extract: async () => {
      await b(/^Extraire/).click();
      await page.locator(".sheet").waitFor();
    },
    times: () => page.locator(".grid label span").allInnerTexts(),
    save: async (name, exact) => {
      const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name, exact }).click()]);
      const path = join(temp, d.suggestedFilename());
      await d.saveAs(path);
      return path;
    },
    shot: (name) => page.screenshot({ path: `${SHOTS}/${name}.png` }),
    done: async () => {
      assert.deepEqual(wrong, [], "errors in the page");
      await context.close();
    },
  };
}
const unzip = (path) => {
  const dir = mkdtempSync(join(temp, "zip-"));
  execFileSync("python3", ["-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;z.extractall(sys.argv[2])", path, dir]);
  return { dir, names: execFileSync("find", [dir, "-type", "f", "-printf", "%P\n"], { encoding: "utf8" }).trim().split("\n").sort() };
};
/** Reads the frame number that the test video writes in its first line. */
const frameOf = (path) => {
  const line = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-vf", "scale=360:640,crop=360:1:0:20,format=gray", "-f", "rawvideo", "-"]);
  return Array.from({ length: 9 }, (_, i) => (line[i * 40 + 20] > 128 ? 2 ** i : 0)).reduce((a, x) => a + x);
};

const only = process.argv[2];
let failed = 0;
async function test(name, run) {
  if (only && !name.includes(only)) return;
  const t0 = Date.now();
  try {
    await run();
    console.log(`ok    ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n${e.stack}`);
    for (const c of browser.contexts()) {
      await c.pages()[0]?.screenshot({ path: `${SHOTS}/failed-${failed}.png` }).catch(() => {});
      await c.close();
    }
  }
}

await test("takes the right images, and puts them in a ZIP", async () => {
  const v = await visitor();
  await v.shot("1-start");
  await v.open("recette.mp4");
  await v.b("Extraire 6 images").waitFor();
  await v.page.waitForTimeout(400);
  await v.shot("2-setup");
  await v.rate(7);
  await v.page.getByLabel("Début").pressSequentially("2");
  await v.page.getByLabel("Fin").pressSequentially("4");
  await v.page.getByLabel("Taille").selectOption("540");
  await v.b("Extraire 6 images").waitFor();
  await v.extract();
  assert.deepEqual(await v.times(), ["0:02", "0:02,33", "0:02,67", "0:03", "0:03,33", "0:03,67"]);
  const { dir, names } = unzip(await v.save(/^Télécharger 6 images/));
  assert.deepEqual(names, ["0001_0m02s00.jpg", "0002_0m02s33.jpg", "0003_0m02s67.jpg", "0004_0m03s00.jpg", "0005_0m03s33.jpg", "0006_0m03s67.jpg"]);
  assert.deepEqual(names.map((n) => frameOf(join(dir, n))), [60, 70, 80, 90, 100, 110]);
  const size = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", join(dir, names[0])], { encoding: "utf8" });
  assert.equal(size.trim(), "304,540");
  assert.deepEqual(v.out, [], "nothing leaves the device");
  await v.done();
});

await test("ffmpeg takes the same images when the browser cannot read the video", async () => {
  const v = await visitor();
  await v.open("hevc.mp4");
  await v.page.getByText("Votre navigateur ne lit pas ce format (hevc)").waitFor();
  await v.shot("3-setup-ffmpeg");
  for (const [rate, frames] of [[5, [0, 30, 60, 90, 120, 150]], [2, [0, 150]]]) {
    await v.rate(rate);
    await v.extract();
    const { dir, names } = unzip(await v.save(/^Télécharger \d+ images/));
    assert.deepEqual(names.map((n) => frameOf(join(dir, n))), frames);
    if (rate === 5) {
      await v.b("Nouvelle vidéo").click();
      await v.b("Effacer et continuer").click();
      await v.open("hevc.mp4");
    }
  }
  assert.deepEqual(v.out, []);
  await v.done();
});

await test("reads a recording without a length, and a turned video", async () => {
  const v = await visitor();
  await v.open("recorded.webm");
  await v.b("Extraire 2 images").waitFor();
  await v.extract();
  assert.deepEqual(await v.times(), ["0:00", "0:02"]);
  await v.done();
  for (const query of ["", "?moteur=ffmpeg"]) {
    const w = await visitor();
    await w.page.goto(`${URL_}/${query}`);
    await w.open("turned.mp4");
    await w.extract();
    await w.page.waitForFunction(() => document.querySelector(".open img")?.naturalWidth);
    const size = await w.page.locator(".open img").evaluate((i) => [i.naturalWidth, i.naturalHeight]);
    assert.deepEqual(size, [360, 640], `turned ${query}`);
    await w.done();
  }
});

await test("says what is wrong with a file", async () => {
  const v = await visitor();
  await v.open("broken.mp4");
  await v.page.getByText("Cette vidéo ne peut pas être lue").waitFor();
  await v.shot("4-error");
  await v.open("sound.mp4");
  await v.page.getByText("Ce fichier n’a que du son").waitFor();
  await v.open("silent.mp4");
  await v.b(/^Extraire/).waitFor();
  assert.equal(await v.page.locator(".notice").count(), 0, "an old error goes away");
  await v.done();
});

await test("refuses what would fill the memory, and proposes a rate that fits", async () => {
  const v = await visitor();
  await v.open("long.mp4");
  await v.b("Extraire 750 images").waitFor();
  assert.ok(await v.b(/^Extraire/).isDisabled());
  await v.page.evaluate(() => scrollTo(0, 1e6));
  await v.shot("11-too-many");
  await v.b("Passer à 1 image toutes les 3 s").click();
  assert.ok(await v.b("Extraire 500 images").isEnabled());
  await v.page.getByLabel("Début").pressSequentially("3000");
  await v.page.getByText("La fin doit venir après le début").waitFor();
  assert.ok(await v.b(/^Extraire/).isDisabled());
  await v.done();
});

await test("cancels, and starts again", async () => {
  for (const [name, query] of [["recette.mp4", ""], ["hevc.mp4", "?moteur=ffmpeg"]]) {
    const v = await visitor();
    await v.page.goto(`${URL_}/${query}`);
    await v.open(name);
    await v.b(/^Extraire/).waitFor();
    await v.rate(9);
    await v.b(/^Extraire/).click();
    await v.page.locator(".preview img").waitFor();
    if (!query) await v.shot("5-working");
    await v.b("Annuler").click();
    await v.page.getByText("Extraction annulée").waitFor();
    await v.rate(4);
    await v.extract();
    assert.equal((await v.times()).length, name === "hevc.mp4" ? 3 : 6);
    await v.done();
  }
});

await test("sets nearly identical images aside, and brings them back", async () => {
  const v = await visitor();
  await v.open("slides.mp4");
  await v.b(/^Extraire/).waitFor();
  await v.rate(5);
  await v.extract();
  assert.equal((await v.times()).length, 12);
  await v.page.getByLabel("Écarter les images presque identiques").check();
  assert.deepEqual(await v.times(), ["0:00", "0:03", "0:06", "0:09"]);
  await v.page.getByText("8 écartées").waitFor();
  assert.equal(unzip(await v.save(/^Télécharger 4 images/)).names.length, 4);
  await v.page.getByLabel("Écarter les images presque identiques").uncheck();
  assert.equal((await v.times()).length, 12);
  await v.done();
});

await test("chooses, deletes, brings back, looks closer", async () => {
  const v = await visitor();
  await v.open("recette.mp4");
  await v.extract();
  await v.page.getByLabel("Choisir l’image à 0:02").check();
  await v.page.getByLabel("Choisir l’image à 0:06").check();
  await v.page.waitForTimeout(300);
  await v.shot("6-results");
  await v.b("Supprimer").click();
  assert.deepEqual(await v.times(), ["0:00", "0:04", "0:08", "0:10"]);
  await v.shot("12-deleted");
  await v.b("Rétablir").click();
  assert.equal((await v.times()).length, 6);
  await v.b("Voir l’image à 0:04").click();
  await v.b("Suivante").click();
  await v.page.locator(".viewer .edge", { hasText: "0:06" }).waitFor();
  await v.page.keyboard.press("ArrowLeft");
  await v.page.locator(".viewer .edge", { hasText: "0:04" }).waitFor();
  const path = await v.save("Télécharger", true);
  assert.equal(frameOf(path), 120);
  assert.match(path, /0003_0m04s00\.jpg$/);
  await v.page.keyboard.press("Escape");
  await v.page.locator(".viewer").waitFor({ state: "detached" });
  await v.page.reload();
  await v.page.locator(".sheet").waitFor();
  assert.equal((await v.times()).length, 6, "a reload loses nothing");
  await v.done();
});

await test("signs in to OpenRouter, sends only the sound, and makes a folder for an agent", async () => {
  const v = await visitor();
  await v.open("recette.mp4");
  await v.b(/^Extraire/).waitFor();
  await v.page.getByLabel("Début").pressSequentially("1");
  await v.page.getByLabel("Début").blur();
  await v.extract();
  await v.b("Se connecter avec OpenRouter").click();
  await v.page.waitForURL(/openrouter\.ai\/auth/);
  const asked = new URL(v.page.url()).searchParams;
  assert.equal(asked.get("callback_url"), `${URL_}/`);
  assert.equal(asked.get("code_challenge_method"), "S256");
  await v.page.goto(`${URL_}/?code=abc&state=${asked.get("state")}`);
  await v.page.getByText("Vous êtes connecté à OpenRouter").waitFor();
  assert.equal(v.page.url(), `${URL_}/`, "the code leaves the address");
  assert.equal((await v.times()).length, 6, "the images are still there");
  await v.page.getByText("part chez OpenRouter, vers ElevenLabs : moins de 0,01 $").waitFor();
  await v.page.locator("section", { hasText: "Ce qui est dit" }).scrollIntoViewIfNeeded();
  await v.shot("7-connected");
  await v.b("Transcrire").click();
  await v.page.getByText("Merci chef !").waitFor();
  await v.page.locator("section", { hasText: "Ce qui est dit" }).scrollIntoViewIfNeeded();
  await v.shot("8-transcript");
  const sent = v.out.filter((r) => r.url.endsWith("/audio/transcriptions") && r.method === "POST");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].headers.authorization, `Bearer ${KEY}`);
  const body = sent[0].body;
  assert.ok(body.includes("elevenlabs/scribe-v3") && body.includes("audio/mpeg"));
  assert.ok(body.length < 11 * 6000 * 1.3, `11 s of sound at 48 kbit/s, not the video: ${body.length}`);
  assert.ok(!body.includes("recette"), "the name of the file stays here");
  await v.b("Copier le texte").click();
  const text = "[0:01] Voix 1 : Bonjour, voici la recette.\n[0:08] Voix 2 : Merci chef !\n";
  assert.equal(await v.page.evaluate(() => navigator.clipboard.readText()), text);
  const { dir, names } = unzip(await v.save("Télécharger le dossier complet"));
  assert.deepEqual(names.filter((n) => !n.startsWith("images/")), ["index.md", "texte.txt"]);
  assert.equal(names.length, 8);
  const index = readFileSync(join(dir, "index.md"), "utf8");
  assert.match(index, /### 0:01\n\n!\[0:01\]\(images\/0001_0m01s00\.jpg\)\n\n> \*\*Voix 1\*\* : Bonjour/);
  assert.match(index, /### 0:07\n\n!\[0:07\]\(images\/0004_0m07s00\.jpg\)\n\n> \*\*Voix 2\*\* : Merci/);
  assert.equal(readFileSync(join(dir, "texte.txt"), "utf8"), text);
  await v.b("Voir l’image à 0:07").click();
  await v.page.locator(".words", { hasText: "Merci chef" }).waitFor();
  await v.page.waitForTimeout(300);
  await v.shot("9-viewer");
  await v.page.keyboard.press("Escape");
  await v.page.reload();
  await v.page.getByText("Merci chef !").waitFor();
  await v.b("Retirer la clé").click();
  assert.equal(await v.page.evaluate(() => JSON.stringify(localStorage)), "{}");
  await v.done();
});

await test("ignores a code that it did not ask for", async () => {
  const v = await visitor();
  await v.page.goto(`${URL_}/?code=abc&state=other`);
  await v.b("Se connecter").count();
  await v.page.evaluate(() => sessionStorage.setItem("instract.sign-in", JSON.stringify({ verifier: "v", state: "s" })));
  await v.page.goto(`${URL_}/?code=abc&state=other`);
  await v.page.getByText("n’a pas abouti").waitFor();
  assert.deepEqual(v.out, []);
  await v.done();
});

await test("takes a pasted key, and explains refusals", async () => {
  let status = 402;
  const v = await visitor({ answer: () => ({ status, json: { error: { message: "stand-in" } } }) });
  await v.open("silent.mp4");
  await v.extract();
  await v.page.getByText("Ou collez une clé").click();
  const key = async (x) => {
    await v.page.getByLabel("Clé", { exact: true }).fill(x);
    await v.b("Utiliser cette clé").click();
  };
  await key("hello");
  await v.page.getByText("Cette clé n’est pas acceptée").waitFor();
  assert.deepEqual(v.out, [], "an unknown key is sent to nobody");
  await key("sk-bad");
  await v.page.getByRole("alert").waitFor();
  await key("sk-proj-stand-in");
  await v.page.getByText("part chez OpenAI, sur votre compte").waitFor();
  await v.b("Transcrire").click();
  await v.page.getByText("Cette vidéo n’a pas de son").waitFor();
  assert.ok(!v.out.some((r) => r.url.includes("transcriptions")));
  await v.b("Nouvelle vidéo").click();
  await v.b("Effacer et continuer").click();
  await v.open("recette.mp4");
  await v.extract();
  await v.b("Transcrire").click();
  await v.page.getByText("Il n’y a plus de crédit").waitFor();
  status = 429;
  await v.b("Transcrire").click();
  await v.page.getByText("Le fournisseur est occupé").waitFor();
  assert.ok(v.out.filter((r) => r.url.includes("transcriptions")).every((r) => r.url.startsWith("https://api.openai.com/v1/")));
  await v.done();
});

await test("receives a video from the Share menu, and is honest about links", async () => {
  const v = await visitor();
  await v.page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((ok) => (navigator.serviceWorker.controller ? ok() : navigator.serviceWorker.addEventListener("controllerchange", ok)))));
  // As Android does: a form with the file, sent from outside the page.
  const share = async (file) => {
    await v.page.goto("about:blank");
    await v.page.setContent(`<form action="${URL_}/share" method="post" enctype="multipart/form-data"><input name="text" value="https://example.com/video/1"><input type="file" name="video"><button>Go</button></form>`);
    if (file) await v.page.locator("[type=file]").setInputFiles(file);
    await v.page.locator("button").click();
  };
  await share(`${V}/recette.mp4`);
  await v.b("Extraire 6 images").waitFor();
  assert.equal(await v.page.locator(".name").innerText(), "recette.mp4");
  assert.equal(v.page.url(), `${URL_}/`);
  await share();
  await v.page.getByText("C’est un lien, pas une vidéo").waitFor();
  await v.shot("10-link");
  await v.done();
});

await test("the policy stops everything else", async () => {
  const v = await visitor();
  const tried = await v.page.evaluate(async () => {
    const no = (f) => f.then(() => "passed", () => "stopped");
    let inline = "stopped";
    const s = document.createElement("script");
    s.textContent = "window.passed = true";
    document.head.append(s);
    if (window.passed) inline = "passed";
    return [await no(fetch("https://example.com/")), inline];
  });
  assert.deepEqual(tried, ["stopped", "stopped"]);
  assert.deepEqual(v.out, []);
  await v.context.close();
});

await test("fits a wide window", async () => {
  const v = await visitor({ width: 1280, height: 800 });
  await v.shot("wide-1-start");
  await v.open("recette.mp4");
  await v.rate(5);
  await v.page.waitForTimeout(400);
  await v.shot("wide-2-setup");
  await v.extract();
  await v.page.getByLabel("Choisir l’image à 0:03").check();
  await v.page.waitForTimeout(400);
  await v.shot("wide-3-results");
  await v.done();
});

// Last: it stops the server.
await test("works offline after the first use", async () => {
  const v = await visitor();
  await v.page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((ok) => (navigator.serviceWorker.controller ? ok() : navigator.serviceWorker.addEventListener("controllerchange", ok)))));
  await v.open("hevc.mp4");
  await v.b(/^Extraire/).waitFor();
  await v.context.setOffline(true);
  server.httpServer.closeAllConnections();
  await new Promise((ok) => server.httpServer.close(ok));
  server = undefined;
  await v.page.reload();
  await v.open("recette.mp4");
  await v.extract();
  assert.equal((await v.times()).length, 6);
  await v.page.reload();
  await v.b("Nouvelle vidéo").click();
  await v.b("Effacer et continuer").click();
  await v.open("hevc.mp4");
  await v.extract();
  assert.equal((await v.times()).length, 3);
  await v.done();
});

await browser.close();
rmSync(temp, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : "all good");
process.exit(failed ? 1 : 0);
