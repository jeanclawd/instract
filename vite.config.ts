import { createHash } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";
import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";

/** Where the app lives on its site: / unless INSTRACT_BASE says /something/. */
const BASE = process.env.INSTRACT_BASE ?? "/";
const CORE = "node_modules/@ffmpeg/core";
const VERSION = JSON.parse(readFileSync(`${CORE}/package.json`, "utf8")).version as string;
const FILES = { "ffmpeg-core.js": "text/javascript", "ffmpeg-core.wasm": "application/wasm" };

/** Serves ffmpeg from our own address, as separate files that only load when they are needed. */
const ffmpeg = (): Plugin => ({
  name: "ffmpeg-core",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const name = Object.keys(FILES).find((f) => req.url?.startsWith(`${BASE}ffmpeg/${VERSION}/${f}`)) as keyof typeof FILES | undefined;
      if (!name) return next();
      res.setHeader("content-type", FILES[name]);
      createReadStream(`${CORE}/dist/esm/${name}`).pipe(res);
    });
  },
  generateBundle() {
    for (const name of Object.keys(FILES)) this.emitFile({ type: "asset", fileName: `ffmpeg/${VERSION}/${name}`, source: readFileSync(`${CORE}/dist/esm/${name}`) });
  },
});

/** Tells the service worker which files belong to this version. */
const serviceWorker = (): Plugin => ({
  name: "service-worker",
  apply: "build",
  generateBundle(_, bundle) {
    const assets = Object.keys(bundle).filter((f) => f.startsWith("assets/"));
    const source = readFileSync("src/sw.js", "utf8");
    const version = createHash("sha256").update(source + assets.join() + readFileSync("index.html")).digest("hex").slice(0, 10);
    this.emitFile({ type: "asset", fileName: "sw.js", source: source.replace('"dev"', JSON.stringify(version)).replace("[/* assets */]", JSON.stringify(assets)) });
  },
});

const policy = /Content-Security-Policy = "([^"]+)"/.exec(readFileSync("netlify.toml", "utf8"))![1]!;

/** The policy in the page too, for a host that cannot send headers, such as GitHub Pages. */
const policyInPage = (): Plugin => ({
  name: "policy-in-page",
  apply: "build",
  // A page cannot say who may frame it: only a header can.
  transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy.replace(/; frame-ancestors [^;]+/, "") }, injectTo: "head-prepend" }],
});

export default defineConfig({
  base: BASE,
  plugins: [preact(), ffmpeg(), serviceWorker(), policyInPage()],
  define: { __FFMPEG__: JSON.stringify(`${BASE}ffmpeg/${VERSION}/`) },
  // The worker of @ffmpeg/ffmpeg must stay a file of its own.
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg"] },
  build: { target: "es2022", assetsInlineLimit: 0 },
  // Under a path, as on GitHub Pages: no headers, so the tests rely on the policy in the page.
  preview: BASE !== "/" ? {} : { headers: { "content-security-policy": policy, "referrer-policy": "no-referrer" } },
});
