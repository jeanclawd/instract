import { effect, useComputed, useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import { connect, connection, connectKey } from "./connect";
import { voicesOf, plainText } from "./folder";
import { clock, type Format, RATES, secondsOf, SIZES, typed } from "./plan";
import * as s from "./state";
import type { Picture } from "./state";
import { t } from "./text";
import { during, PRICE } from "./transcribe";
import { Trouble } from "./trouble";

/** Addresses for blobs, given back when the element goes. */
function useAddress(data: Blob | null | undefined) {
  const url = useMemo(() => (data ? URL.createObjectURL(data) : undefined), [data]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return url;
}

export function App() {
  return (
    <>
      <header class="top">
        <h1>
          in<b>stract</b>
        </h1>
        {s.screen.value === "results" && <Fresh />}
      </header>
      <main class={s.screen.value}>
        <Notice />
        {{ start: Start, setup: Setup, working: Working, results: Results }[s.screen.value]()}
      </main>
    </>
  );
}

function Notice() {
  const n = s.notice.value;
  return (
    <div role="status">
      {n && (
        <div class={n.bad ? "notice bad" : "notice"}>
          <p>{n.text}</p>
          {n.detail && (
            <details>
              <summary>{t.details}</summary>
              <pre>{n.detail}</pre>
            </details>
          )}
          <button class="plain" onClick={() => (s.notice.value = null)}>
            {t.close}
          </button>
        </div>
      )}
    </div>
  );
}

function Pick({ children, quiet }: { children: ComponentChildren; quiet?: boolean }) {
  return (
    <label class={quiet ? "button plain" : "button main"}>
      {children}
      <input
        type="file"
        accept="video/*,.mkv,.mov"
        class="hidden"
        disabled={!!s.reading.value}
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void s.choose(f);
        }}
      />
    </label>
  );
}

/** Android tells when the app can be installed. */
let prompt: (Event & { prompt(): Promise<unknown> }) | undefined;
const canInstall = { value: false, listeners: new Set<(x: boolean) => void>() };
const installable = (x: boolean) => {
  canInstall.value = x;
  for (const f of canInstall.listeners) f(x);
};
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  prompt = e as typeof prompt;
  installable(true);
});
addEventListener("appinstalled", () => installable(false));
function Install() {
  const yes = useSignal(canInstall.value);
  useEffect(() => {
    const f = (x: boolean) => (yes.value = x);
    canInstall.listeners.add(f);
    return () => void canInstall.listeners.delete(f);
  }, []);
  if (!yes.value) return null;
  return (
    <button class="button" onClick={() => void prompt?.prompt()}>
      {t.install}
    </button>
  );
}

function Start() {
  const over = useSignal(false);
  return (
    <div
      class={over.value ? "drop over" : "drop"}
      onDragOver={(e) => {
        e.preventDefault();
        over.value = true;
      }}
      onDragLeave={() => (over.value = false)}
      onDrop={(e) => {
        e.preventDefault();
        over.value = false;
        const f = e.dataTransfer?.files[0];
        if (f) void s.choose(f);
      }}
    >
      <p class="tagline">{t.tagline}</p>
      {s.linkShared.value && (
        <div class="notice">
          <h2>{t.link.title}</h2>
          <p>{t.link.text}</p>
        </div>
      )}
      <div class="strip">
        {s.reading.value ? (
          <>
            <p class="busy">{s.reading.value === "ffmpeg" ? t.slower : t.reading}</p>
            <button class="button" onClick={s.cancel}>
              {t.cancel}
            </button>
          </>
        ) : (
          <Pick>{t.choose}</Pick>
        )}
        <p class="wide-only">{t.drop}</p>
        <p>{t.private}</p>
      </div>
      <section>
        <h2>{t.howTitle}</h2>
        {t.how.map((x) => (
          <p key={x}>{x}</p>
        ))}
        <p class="muted">{t.rights}</p>
      </section>
      <Install />
    </div>
  );
}

function Time({ label, value, set, empty }: { label: string; value: number; set: (x: number) => void; empty: number }) {
  const text = useSignal(value === empty ? "" : clock(value));
  return (
    <label class="field">
      <span>{label}</span>
      <input
        inputMode="numeric"
        autocomplete="off"
        placeholder={clock(empty)}
        value={text.value}
        onInput={(e) => {
          text.value = e.currentTarget.value = typed(e.currentTarget.value);
          set(secondsOf(text.value) ?? empty);
        }}
        onBlur={() => (text.value = text.value && clock(secondsOf(text.value)!))}
      />
    </label>
  );
}

function Setup() {
  const url = useAddress(s.file.value);
  const plan = s.plan.value;
  const info = s.info.value!;
  const n = s.times.value.length;
  const set = (x: Partial<typeof plan>) => (s.plan.value = { ...s.plan.value, ...x });
  return (
    <>
      <div class="film">
        {info.by === "browser" ? <video src={url} controls playsInline muted preload="metadata" /> : <p>{t.slow(info.codec)}</p>}
        <p class="edge">
          <span class="name">{s.file.value!.name}</span> <span>{clock(info.duration)}</span>
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void s.extract();
        }}
      >
        <div class="field rate">
          <span>{t.rate}</span>
          <output>{t.rateOf(plan.rate)}</output>
          <input type="range" aria-label={t.rate} min={0} max={RATES.length - 1} step={1} value={RATES.indexOf(plan.rate)} aria-valuetext={t.rateOf(plan.rate)} onInput={(e) => set({ rate: RATES[Number(e.currentTarget.value)]! })} />
        </div>
        <div class="pair">
          <Time label={t.from} value={plan.start} empty={0} set={(start) => set({ start })} />
          <Time label={t.to} value={plan.end} empty={info.duration} set={(end) => set({ end: Math.min(end, info.duration) })} />
        </div>
        <p class="muted small">{t.timeHelp}</p>
        <div class="pair">
          <label class="field">
            <span>{t.size}</span>
            <select value={plan.size} onChange={(e) => set({ size: Number(e.currentTarget.value) })}>
              {SIZES.map((x) => (
                <option key={x} value={x}>
                  {t.sizeOf(x)}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>{t.format}</span>
            <select value={plan.format} onChange={(e) => set({ format: e.currentTarget.value as Format })}>
              {(["jpeg", "png"] as const).map((x) => (
                <option key={x} value={x}>
                  {t.formats[x]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p class="count" aria-live="polite">
          {n ? t.count(n, s.weight.value) : t.badTimes}
        </p>
        {s.over.value && (
          <div class="notice bad">
            <p>{t.tooMany}</p>
            {s.fitting.value && (
              <button type="button" class="button" onClick={() => set({ rate: s.fitting.value! })}>
                {t.slowDown(t.rateOf(s.fitting.value))}
              </button>
            )}
          </div>
        )}
        <button class="button main" disabled={!n || s.over.value}>
          {n ? t.extract(n) : t.extract(0)}
        </button>
        <Pick quiet>{t.change}</Pick>
      </form>
    </>
  );
}

function Working() {
  const { done, all, last } = s.progress.value;
  const url = useAddress(last);
  return (
    <div class="film working-now">
      <div class="preview">{url && <img src={url} alt="" />}</div>
      <progress max={all} value={done} aria-label={t.working(done, all)} />
      <p class="edge">
        <span>{t.working(done, all)}</span>
      </p>
      <p>{t.keepOpen}</p>
      <button class="button" onClick={s.cancel}>
        {t.cancel}
      </button>
    </div>
  );
}

function Fresh() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button class="plain" onClick={() => dialog.current!.showModal()}>
        {t.fresh}
      </button>
      <dialog ref={dialog} class="ask">
        <p>{t.freshSure}</p>
        <button class="button main" onClick={() => void s.fresh()}>
          {t.freshYes}
        </button>
        <button class="button" onClick={() => dialog.current!.close()}>
          {t.cancel}
        </button>
      </dialog>
    </>
  );
}

function Results() {
  const seen = useSignal<Picture | null>(null);
  const shown = s.shown.value;
  const n = s.nChosen.value;
  return (
    <>
      <div class="sheet">
        <div class="bar">
          <h2>{n ? t.chosen(n) : t.images(shown.length)}</h2>
          {shown.length > 0 && (
            <button class="plain" onClick={s.chooseAll}>
              {n === shown.length ? t.none : t.all}
            </button>
          )}
        </div>
        {shown.length === 0 && <p>{t.empty}</p>}
        <ul class="grid">
          {shown.map((p) => (
            <Tile key={p.t} p={p} open={() => (seen.value = p)} />
          ))}
        </ul>
      </div>
      {(shown.length > 0 || s.deleted.value.length > 0) && (
        <div class="actions">
          {s.deleted.value.length > 0 && (
            <p class="undo" role="status">
              {t.removed(s.deleted.value.length)}{" "}
              <button class="plain" onClick={s.undo}>
                {t.undo}
              </button>
            </p>
          )}
          {shown.length > 0 && (
            <button class="button main" onClick={() => void s.download(s.picked.value)}>
              {t.zip(s.picked.value.length)}
            </button>
          )}
          {n > 0 && s.canShare && (
            <button class="button" onClick={() => void s.share(s.picked.value)}>
              {t.share}
            </button>
          )}
          {n > 0 && (
            <button class="button" onClick={() => s.remove(s.picked.value)}>
              {t.remove}
            </button>
          )}
        </div>
      )}
      <Similar />
      <Words />
      {shown.length > 0 && (
        <section>
          <h2>{t.forAgent}</h2>
          <p>{t.forAgentNote}</p>
          <button class="button" onClick={() => void s.downloadFolder()}>
            {t.exportAll}
          </button>
        </section>
      )}
      {seen.value && <Viewer at={seen.value} go={(p) => (seen.value = p)} />}
    </>
  );
}

function Tile({ p, open }: { p: Picture; open: () => void }) {
  const url = useAddress(p.data);
  const time = clock(p.t, true);
  const on = s.chosen.value.has(p);
  return (
    <li class={on ? "on" : ""}>
      <button class="open" aria-label={t.open(time)} onClick={open}>
        <img src={url} alt="" loading="lazy" decoding="async" />
      </button>
      <label>
        <input type="checkbox" checked={on} aria-label={t.pick(time)} onChange={() => s.toggle(p)} />
        <span>{time}</span>
      </label>
    </li>
  );
}

function Viewer({ at, go }: { at: Picture; go: (p: Picture | null) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const url = useAddress(at.data);
  const shown = s.shown.value;
  const i = shown.indexOf(at);
  const [before, after] = [shown[i - 1], shown[i + 1]];
  const from = useRef(0);
  useEffect(() => dialog.current!.showModal(), []);
  const words = s.said.value && i >= 0 ? during(s.said.value, shown.map((p) => p.t), i) : [];
  return (
    <dialog
      ref={dialog}
      class="viewer"
      aria-label={t.open(clock(at.t, true))}
      onClose={() => go(null)}
      onKeyDown={(e) => {
        const next = e.key === "ArrowLeft" ? before : e.key === "ArrowRight" ? after : undefined;
        if (next) go(next);
      }}
    >
      <div class="bar">
        <span class="edge">{clock(at.t, true)}</span>
        <button class="plain" onClick={() => dialog.current!.close()}>
          {t.close}
        </button>
      </div>
      <img
        src={url}
        alt=""
        draggable={false}
        onTouchStart={(e) => (from.current = e.touches.length === 1 ? e.touches[0]!.clientX : NaN)}
        onTouchEnd={(e) => {
          const moved = e.changedTouches[0]!.clientX - from.current;
          const next = moved > 50 ? before : moved < -50 ? after : undefined;
          if (next) go(next);
        }}
      />
      {words.length > 0 && <p class="words">{words.map((x) => x.text).join(" ")}</p>}
      <div class="bar">
        <button class="button" disabled={!before} onClick={() => go(before!)}>
          {t.before}
        </button>
        <button class="button" disabled={!after} onClick={() => go(after!)}>
          {t.after}
        </button>
      </div>
      <div class="bar">
        <button class="plain" onClick={() => void s.download([at])}>
          {t.download}
        </button>
        {s.canShare && (
          <button class="plain" onClick={() => void s.share([at])}>
            {t.share}
          </button>
        )}
        <button
          class="plain"
          onClick={() => {
            const next = after ?? before;
            s.remove([at]);
            if (next) go(next);
            else dialog.current!.close();
          }}
        >
          {t.remove}
        </button>
      </div>
    </dialog>
  );
}

const USUAL = 8;
function Similar() {
  const x = s.threshold.value;
  return (
    <section>
      <label class="switch">
        <input type="checkbox" role="switch" checked={x !== undefined} onChange={(e) => s.setThreshold(e.currentTarget.checked ? USUAL : undefined)} />
        <span>{t.similar}</span>
      </label>
      {x !== undefined && (
        <div class="field rate">
          <output>{t.similarOf(s.aside.value)}</output>
          <input type="range" aria-label={t.threshold} min={1} max={40} value={x} onInput={(e) => s.setThreshold(Number(e.currentTarget.value))} />
          <span class="ends">
            <span>{t.thresholdEnds[0]}</span>
            <span>{t.thresholdEnds[1]}</span>
          </span>
        </div>
      )}
    </section>
  );
}

function Words() {
  const said = s.said.value;
  const c = connection.value;
  const copied = useSignal(false);
  const plan = s.source.value!.plan;
  const minutes = (plan.end - plan.start) / 60;
  const who = useComputed(() => voicesOf(s.said.value ?? []));
  return (
    <section>
      <h2>{t.words}</h2>
      {said &&
        (said.length ? (
          <>
            <ol class="said">
              {said.map((x, i) => (
                <li key={i}>
                  <span class="time">{clock(x.start)}</span>
                  <p>
                    {who.value(x.voice) && <b>{who.value(x.voice)} </b>}
                    {x.text}
                  </p>
                </li>
              ))}
            </ol>
            <button
              class="button"
              onClick={() =>
                void navigator.clipboard.writeText(plainText(said)).then(() => {
                  copied.value = true;
                  setTimeout(() => (copied.value = false), 2000);
                })
              }
            >
              {copied.value ? t.copied : t.copy}
            </button>
          </>
        ) : (
          <p>{t.silent}</p>
        ))}
      {s.hearing.value ? (
        <div class="busy">
          <p>{s.hearing.value === "sound" ? t.preparing : t.sending}</p>
          <button class="button" onClick={s.cancel}>
            {t.cancel}
          </button>
        </div>
      ) : c ? (
        <>
          <p>{c.provider === "openrouter" ? t.goes.openrouter(minutes, (minutes / 60) * PRICE.openrouter!) : t.goes.openai(minutes)}</p>
          {!s.engineReady.value && <p class="muted small">{t.engineNote}</p>}
          <button class={said ? "button" : "button main"} onClick={() => void s.transcribe()}>
            {said ? t.again : t.transcribe}
          </button>
          <button class="plain" onClick={() => connect(null)}>
            {t.disconnect}
          </button>
        </>
      ) : (
        <Connect />
      )}
    </section>
  );
}

function Connect() {
  const wrong = useSignal("");
  const busy = useSignal(false);
  return (
    <>
      <p>{t.wordsNote}</p>
      <button class="button main" onClick={() => void s.signIn()}>
        {t.signIn}
      </button>
      <details class="key">
        <summary>{t.orKey}</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            busy.value = true;
            wrong.value = "";
            connectKey(String(new FormData(e.currentTarget).get("key")))
              .catch((err) => (wrong.value = t.trouble[err instanceof Trouble ? err.kind : "network"]))
              .finally(() => (busy.value = false));
          }}
        >
          <label class="field">
            <span>{t.key}</span>
            <input name="key" type="password" autocomplete="off" required placeholder="sk-…" />
          </label>
          {wrong.value && (
            <p class="wrong" role="alert">
              {wrong.value}
            </p>
          )}
          <button class="button" disabled={busy.value}>
            {t.useKey}
          </button>
        </form>
      </details>
      <p class="muted small">{t.keyNote}</p>
    </>
  );
}

// A new screen starts at its top.
let last = s.screen.value;
effect(() => {
  if (s.screen.value !== last) {
    last = s.screen.value;
    scrollTo(0, 0);
  }
});
