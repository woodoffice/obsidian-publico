// Lists what Find would show for a subject, best first, with where each image came from.
// node --experimental-strip-types scripts/diagnose.ts "Bob Dylan" [Q-id] [person|work|other]
import { findAll } from '../src/providers/find.ts';
import { junkReason, rank, score } from '../src/rank.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';
import type { Subject } from '../src/types.ts';

const [title = 'Bob Dylan', wikidata = '', kind = 'other'] = process.argv.slice(2);
const get = async (url: string) => {
  const res = await fetch(url, { headers: { 'Api-User-Agent': 'Publico-diagnose/0.2 (Obsidian plugin)', 'User-Agent': 'Publico-diagnose/0.2' } });
  if (!res.ok) { console.error('HTTP', res.status, url.slice(0, 120)); throw new Error(String(res.status)); }
  return res.json() as Promise<unknown>;
};
const subject = { title, wikidata, wikipediaTitle: '', wikipediaLang: '', makers: [], kind } as unknown as Subject;
const res = await findAll(get, subject, { lang: 'en', limit: 30, search: 'always', museums: true, sources: DEFAULT_SETTINGS.sources, keys: DEFAULT_SETTINGS.keys });
const counts: Record<string, number> = {};
for (const c of res.candidates) counts[c.provider] = (counts[c.provider] ?? 0) + 1;
console.log('qid', res.wikidata, 'kind', res.kind, '\nper source', counts, '\nmore pages from', res.more.map((m) => m.label));
const { kept } = rank(res.candidates, res.kind);
kept.slice(0, 60).forEach((c, i) => console.log(String(i + 1).padStart(2), String(score(c, res.kind)).padStart(3), c.matchedBy.padEnd(9), `${c.width}x${c.height}`.padEnd(10), c.licence.padEnd(14), c.provider.slice(0, 22).padEnd(22), c.title.slice(0, 60)));
console.log('\ndropped:');
for (const c of res.candidates) { const r = junkReason(c); if (r) console.log(' ', r.padEnd(28), c.matchedBy.padEnd(9), c.title.slice(0, 70)); }
