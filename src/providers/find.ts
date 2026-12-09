import type { SubjectKind } from '../rank.ts';
import type { Candidate, Fetcher, Pager, Subject } from '../types.ts';
import { aicById, metById, museumPagers, relevant, type SourceOptions } from './museums.ts';
import { findCandidates, type FindOptions } from './wikimedia.ts';

/** The same pager, keeping only results that pass the test. */
function filtered(p: Pager, keep: (c: Candidate) => boolean): Pager {
  return {
    label: p.label,
    matchedBy: p.matchedBy,
    get done() { return p.done; },
    set done(v: boolean) { p.done = v; },
    next: async () => (await p.next()).filter(keep),
  };
}

export interface FindAllResult { candidates: Candidate[]; wikidata: string; notes: string[]; more: Pager[]; kind: SubjectKind; failed: string[] }

/**
 * Wikimedia first, museums and archives alongside. The museum searches start at once and stream in as they land;
 * once Wikidata is read, a work's own museum records are fetched by ID. museums: false keeps only the direct lookups (Quick grab).
 */
export async function findAll(get: Fetcher, subject: Subject, opts: FindOptions & SourceOptions & { museums: boolean }): Promise<FindAllResult> {
  let wm: Candidate[] = [];
  const direct: Candidate[] = [];
  const outside: Candidate[] = [];
  const all = () => { const ids = new Set<string>(); return [...wm, ...direct, ...outside].filter((c) => !ids.has(c.id) && !!ids.add(c.id)); };
  const emit = () => opts.onProgress?.('search', all());
  const seen = new Set<string>();
  const failed: string[] = [];
  const typed = opts.query?.trim() ?? '';
  const text = typed || [subject.title, ...(subject.kind === 'work' ? subject.makers.slice(0, 1) : [])].join(' ');
  const person = subject.kind === 'person';
  const pagers = (opts.museums ? museumPagers(get, text, opts, seen, person) : []).map((p) => filtered(p, (c) => relevant(c, typed || subject.title, person && !typed)));
  const firstPages = pagers.map((p) => p.next().then((items) => { outside.push(...items); emit(); }, (err: unknown) => { p.done = true; failed.push(p.label); console.warn('Publico:', p.label, err); }));

  const res = await findCandidates(get, subject, { ...opts, onProgress: (_stage, found) => { wm = found; emit(); } });
  wm = res.candidates;
  const { item } = res;
  const lookups: Promise<Candidate[]>[] = [];
  if (item.metId) lookups.push(metById(get, item.metId));
  if (item.aicId) lookups.push(aicById(get, item.aicId));
  for (const list of await Promise.all(lookups.map((p) => p.catch(() => [] as Candidate[])))) for (const c of list) { seen.add(c.id); direct.push(c); }
  emit();
  await Promise.all(firstPages);

  const kind: SubjectKind = subject.kind !== 'other' ? subject.kind : item.human ? 'person' : item.made || item.metId || item.aicId ? 'work' : 'other';
  return { candidates: all(), wikidata: res.wikidata, notes: res.notes, more: [...res.more, ...pagers.filter((p) => !p.done)], kind, failed };
}
