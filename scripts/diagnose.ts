// Lists what Find would show for a subject, best first, with why each image ranks where it does.
// node --experimental-strip-types scripts/diagnose.ts "Bob Dylan" [Q-id] [person|work|other]
import { findCandidates } from '../src/providers/wikimedia.ts';
import { junkReason, rank, score } from '../src/rank.ts';
import type { Subject } from '../src/types.ts';

const [title = 'Bob Dylan', wikidata = '', kind = 'person'] = process.argv.slice(2);
const get = async (url: string) => (await fetch(url, { headers: { 'Api-User-Agent': 'Publico-diagnose/0.1 (Obsidian plugin)' } })).json() as Promise<unknown>;
const subject = { title, wikidata, wikipediaTitle: '', wikipediaLang: '', makers: [], kind } as unknown as Subject;
const res = await findCandidates(get, subject, { lang: 'en', limit: 30, search: 'always' });
const counts: Record<string, number> = {};
for (const c of res.candidates) counts[c.matchedBy] = (counts[c.matchedBy] ?? 0) + 1;
console.log('qid', res.wikidata, 'found per source', counts);
const { kept } = rank(res.candidates, kind as 'person');
kept.slice(0, 60).forEach((c, i) => console.log(String(i + 1).padStart(2), String(score(c, kind as 'person')).padStart(3), c.matchedBy.padEnd(9), `${c.width}x${c.height}`.padEnd(10), c.licence.padEnd(14), c.title.slice(0, 70)));
console.log('\ndropped:');
for (const c of res.candidates) { const r = junkReason(c); if (r) console.log(' ', r.padEnd(28), c.matchedBy.padEnd(9), c.title.slice(0, 70)); }
