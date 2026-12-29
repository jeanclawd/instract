// The folder for an agent: an index in Markdown that ties each image to what is said while it shows.
import { clock, type Plan } from "./plan";
import { t } from "./text";
import { during, type Said } from "./transcribe";

/** Numbers the voices as they come. Empty when there is only one. */
export function voicesOf(said: Said[]): (voice: string) => string {
  const all = [...new Set(said.map((s) => s.voice))];
  return (voice) => (all.length > 1 ? t.voice(all.indexOf(voice) + 1) : "");
}
export function plainText(said: Said[]): string {
  const who = voicesOf(said);
  return said.map((s) => `[${clock(s.start)}] ${who(s.voice) && `${who(s.voice)} : `}${s.text}`).join("\n") + "\n";
}
/** What people say or name must not become a title, a link or a tag in the index. */
const plain = (x: string) => x.replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");

export function indexOf(f: { name: string; duration: number; plan: Plan; images: { t: number; name: string }[]; said: Said[] | null; similar: boolean }): string {
  const { index } = t;
  const who = voicesOf(f.said ?? []);
  const line = (s: Said) => `${who(s.voice) && `**${who(s.voice)}** : `}${plain(s.text)}`;
  const times = f.images.map((i) => i.t);
  return [
    index.title(plain(f.name)),
    [index.about(clock(f.duration), `${clock(f.plan.start)} – ${clock(f.plan.end)}`, t.rateOf(f.plan.rate)), f.similar && index.similar, f.said ? index.automatic : index.noWords].filter(Boolean).join(" "),
    index.images,
    ...f.images.map((image, i) => [`### ${clock(image.t, true)}`, `![${clock(image.t, true)}](images/${image.name})`, ...during(f.said ?? [], times, i).map((s) => `> ${line(s)}`)].join("\n\n")),
    ...(f.said?.length ? [index.words, f.said.map((s) => `- ${clock(s.start)} ${line(s)}`).join("\n")] : []),
  ].join("\n\n") + "\n";
}
