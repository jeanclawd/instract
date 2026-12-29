// Speech to text, by the connected provider. Only the sound goes there.
import { API, type Connection, type Provider } from "./connect";
import { Trouble } from "./trouble";

/** One moment of speech, by one voice. Times are in seconds of the video. */
export interface Said {
  start: number;
  end: number;
  voice: string;
  text: string;
}
/** The longest sound to send at once, in minutes. At 48 kbit/s an hour is 22 MB, and 25 MB is the most they take. */
export const LONGEST: Record<Provider, number> = { openrouter: 60, openai: 20 };
/** Dollars for an hour, when we know it. */
export const PRICE: Partial<Record<Provider, number>> = { openrouter: 0.2 };

const ASK: Record<Provider, Record<string, string>> = {
  openrouter: { model: "elevenlabs/scribe-v3", response_format: "verbose_json", diarize: "true" },
  openai: { model: "gpt-4o-transcribe-diarize", response_format: "diarized_json", chunking_strategy: "auto" },
};

export async function transcribe({ provider, key }: Connection, sound: Blob, start: number, signal: AbortSignal): Promise<Said[]> {
  const form = new FormData();
  for (const [k, v] of Object.entries(ASK[provider])) form.set(k, v);
  form.set("file", sound, "sound.mp3");
  let res: Response;
  try {
    res = await fetch(`${API[provider]}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal });
  } catch (err) {
    signal.throwIfAborted();
    throw new Trouble("network", String(err));
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const kind = ({ 401: "key", 402: "money", 403: "key", 429: "busy" } as const)[res.status as 401] ?? "provider";
    throw new Trouble(kind, String(body?.error?.message ?? res.status).slice(0, 300));
  }
  return momentsOf(body).map((s) => ({ ...s, start: s.start + start, end: s.end + start }));
}

/** Short, so that the words can sit next to an image. */
const LONG = 10;
type Piece = { text?: unknown; word?: unknown; start?: unknown; end?: unknown; speaker?: unknown };
/** Providers give segments, words or both, with the voices in one of them. */
export function momentsOf(raw: { text?: unknown; segments?: unknown; words?: unknown }): Said[] {
  const list = (x: unknown) => (Array.isArray(x) ? (x as Piece[]) : []);
  const named = (x: Piece[]) => x.some((p) => p.speaker != null);
  const [segments, words] = [list(raw.segments), list(raw.words)];
  const pieces = named(words) ? words : segments.length ? segments : words.length ? words : [{ text: raw.text }];
  const out: Said[] = [];
  for (const p of pieces) {
    const text = String(p.text ?? p.word ?? "").trim();
    if (!text) continue;
    const last = out.at(-1);
    const voice = String(p.speaker ?? last?.voice ?? "");
    const start = Math.max(0, Number(p.start) || 0);
    const end = Math.max(start, Number(p.end) || 0);
    const full = last && (/[.!?…]$/.test(last.text) ? start - last.start > LONG / 2 : start - last.start > 2 * LONG);
    if (last && last.voice === voice && !full && start - last.end < 2) {
      last.text += /^[,.;…)]/.test(text) ? text : ` ${text}`;
      last.end = Math.max(last.end, end);
    } else out.push({ start, end, voice, text });
  }
  return out;
}
/** What is said from this time until the next one. The first image also takes what came before it. */
export const during = (said: Said[], times: number[], i: number) => said.filter((s) => (i === 0 || s.start >= times[i]!) && (i === times.length - 1 || s.start < times[i + 1]!));
