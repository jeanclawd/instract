// The provider that writes down the sound: OpenRouter, signed in with PKCE in this tab or with a key, or
// OpenAI with a key. The key stays in this browser. https://openrouter.ai/docs/guides/overview/auth/oauth
import { signal } from "@preact/signals";
import { Trouble } from "./trouble";

export type Provider = "openrouter" | "openai";
export interface Connection {
  provider: Provider;
  key: string;
}
export const API: Record<Provider, string> = { openrouter: "https://openrouter.ai/api/v1", openai: "https://api.openai.com/v1" };

const PLACE = "instract.connection";
const PENDING = "instract.sign-in";
function saved(): Connection | null {
  try {
    const c = JSON.parse(localStorage.getItem(PLACE) ?? "null");
    return c && c.provider in API && typeof c.key === "string" ? c : null;
  } catch {
    return null;
  }
}
export const connection = signal<Connection | null>(saved());
export function connect(c: Connection | null) {
  connection.value = c;
  if (c) localStorage.setItem(PLACE, JSON.stringify(c));
  else localStorage.removeItem(PLACE);
}
/** Keys say whose they are, so nobody has to choose. */
export const providerOf = (key: string): Provider | undefined => (/^sk-or-/.test(key) ? "openrouter" : /^sk-/.test(key) ? "openai" : undefined);

export async function connectKey(text: string) {
  const key = text.trim();
  const provider = providerOf(key);
  if (!provider) throw new Trouble("key");
  const res = await fetch(`${API[provider]}/${provider === "openrouter" ? "key" : "models"}`, { headers: { authorization: `Bearer ${key}` } }).catch((err) => {
    throw new Trouble("network", String(err));
  });
  if (res.status === 401 || res.status === 403) throw new Trouble("key");
  if (!res.ok) throw new Trouble("provider", String(res.status));
  connect({ provider, key });
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

export async function signIn() {
  const pending = { verifier: random(), state: random() };
  sessionStorage.setItem(PENDING, JSON.stringify(pending));
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pending.verifier))));
  const url = new URL("https://openrouter.ai/auth");
  // The name, the limit in dollars and the end are what OpenRouter suggests to the user, who can change them.
  url.search = new URLSearchParams({ callback_url: location.origin + import.meta.env.BASE_URL, code_challenge: challenge, code_challenge_method: "S256", state: pending.state, key_label: "instract", limit: "5", expiration: "90-days" }).toString();
  location.assign(url);
}
/** When the page opens again. A code that this tab did not ask for is ignored: it would put somebody else's key here. */
export async function finishSignIn(): Promise<"none" | "ok" | "refused" | "failed"> {
  const text = sessionStorage.getItem(PENDING);
  if (!text) return "none";
  sessionStorage.removeItem(PENDING);
  const query = new URLSearchParams(location.search);
  history.replaceState(null, "", import.meta.env.BASE_URL);
  const { verifier, state } = JSON.parse(text) as { verifier: string; state: string };
  const code = query.get("code");
  if (!code || query.get("state") !== state) return "refused";
  try {
    const res = await fetch(`${API.openrouter}/auth/keys`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }) });
    const { key } = (await res.json()) as { key?: string };
    if (!res.ok || !key) return "failed";
    connect({ provider: "openrouter", key });
    return "ok";
  } catch {
    return "failed";
  }
}
