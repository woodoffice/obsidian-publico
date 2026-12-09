import type { Candidate, MatchSource } from './types.ts';

export type SubjectKind = 'person' | 'work' | 'other';

const JUNK = /screenshot|screen shot|bildschirmfoto|logo|wordmark|\bflag\b|coat of arms|wappen|signature|unterschrift|\bicon\b|\bmap\b|locator|diagram|qr code|barcode|\bstamp\b|banknote/i;
const PERSON_HINT = /portrait|porträt|photograph of|\bphoto\b|bildnis/i;

/** Things that are almost never the image a note wants. */
export function junkReason(c: Candidate, minSide = 300): string | null {
  const text = `${c.id} ${c.title} ${c.description}`;
  if (JUNK.test(text)) return 'not a picture of the subject';
  // The note's own Wikipedia or Wikidata image is kept however small: non-free portraits are kept low-resolution on purpose.
  const own = c.matchedBy === 'wikipedia' || c.matchedBy === 'wikidata';
  if (!own && c.width && c.height && Math.min(c.width, c.height) < minSide) return 'too small';
  if (c.width && c.height) {
    const ratio = c.width / c.height;
    if (ratio > 3.2 || ratio < 0.3) return 'odd shape';
  }
  return null;
}

const BASE: Record<SubjectKind, Record<MatchSource, number>> = {
  person: { wikipedia: 100, wikidata: 96, depicts: 80, creator: 60, category: 50, search: 20 },
  work: { wikidata: 100, wikipedia: 96, depicts: 85, category: 60, creator: 40, search: 20 },
  other: { wikidata: 100, wikipedia: 96, depicts: 80, category: 60, creator: 50, search: 20 },
};

export function score(c: Candidate, kind: SubjectKind): number {
  let s = BASE[kind][c.matchedBy];
  const text = `${c.title} ${c.description}`;
  if (kind === 'person' && PERSON_HINT.test(text)) s += 8;
  if (c.mime === 'image/jpeg' || c.mime === 'image/tiff') s += 3; // photographs and scans over drawings and graphics
  if (c.mime === 'image/png' || c.mime === 'image/gif') s -= 6;
  const px = c.width * c.height;
  if (px >= 2_000_000) s += 4; else if (px >= 600_000) s += 2; else if (px && px < 250_000) s -= 4;
  return s;
}

/** Drop junk, then order best first. Ties keep the order the sources gave. */
export function rank(list: Candidate[], kind: SubjectKind): { kept: Candidate[]; dropped: number } {
  const kept: { c: Candidate; s: number; i: number }[] = [];
  let dropped = 0;
  list.forEach((c, i) => {
    if (junkReason(c)) dropped++;
    else kept.push({ c, s: score(c, kind), i });
  });
  kept.sort((a, b) => b.s - a.s || a.i - b.i);
  return { kept: kept.map((k) => k.c), dropped };
}

const WORK_TYPES = /work|painting|book|novel|film|building|object|sculpture|photograph|poster|album|print|textile|chair|furniture|typeface|manuscript|artifact|artefact/i;

export function kindFromType(type: unknown): SubjectKind {
  const t = typeof type === 'string' ? type : '';
  if (/^person$|^people$/i.test(t)) return 'person';
  if (WORK_TYPES.test(t)) return 'work';
  return 'other';
}
