import type { Candidate, MatchSource } from './types.ts';

export type SubjectKind = 'person' | 'work' | 'place' | 'other';

const JUNK = /screenshot|screen shot|bildschirmfoto|logo|wordmark|\bflag\b|coat of arms|wappen|signature|unterschrift|\bicon\b|\bmap\b|locator|diagram|qr code|barcode|\bstamp\b|banknote/i;
const PERSON_HINT = /portrait|porträt|photograph of|\bphoto\b|bildnis|performing|in concert|\blive\b|on stage|interview|\bin (1[89]|20)\d\d\b/i;
// Things named after a person, or about them, that are not pictures of them.
const ABOUT_NOT_OF = /\bsingles?\b|\brecords\b|discography|record label|columbia records|\bcbs\b|\bstereo\b|sheet music|lyrics|manuscript|handwrit|autograph|letters?\b|\bnobel\b|exhibits?\b|exhibitions? in|streets? named|roads? named|named after|in popular culture|\bbooks? by\b|\brecord\b|\bsingle\b|\blabel\b|vinyl|\b45\b|\brpm\b|album|\bsleeve\b|\bcd\b|exhibition|exposition|ausstellung|museum|\bstore\b|\bshop\b|\bdrive\b|\bstreet\b|\bavenue\b|\bstraße\b|\bstrasse\b|\bgatan\b|\bsign\b|plaque|poster|\bstatue\b|\bbust\b|mural|graffiti|\bgrave\b|tomb|memorial|monument|\bhouse\b|birthplace|ticket|\bbook\b|cover of|magazine|newspaper|stamp|coin/i;

/** Things that are almost never the image a note wants. */
export function junkReason(c: Candidate, minSide = 300): string | null {
  const text = `${c.id} ${c.title} ${c.description}`;
  // The note's own Wikidata or Wikipedia image is trusted, even a map or a flag: for a place that is often right.
  if (JUNK.test(text) && c.matchedBy !== 'wikidata' && c.matchedBy !== 'wikipedia') return 'not a picture of the subject';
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
  // A person's own photos come from Wikimedia and archives; museums mostly hold what they made.
  person: { wikipedia: 100, wikidata: 96, 'museum-id': 90, depicts: 80, category: 60, archive: 55, creator: 45, museum: 40, openverse: 30, search: 20 },
  // A work's best image is the museum's own scan, reached through its ID on Wikidata.
  work: { 'museum-id': 102, wikidata: 100, wikipedia: 96, depicts: 85, museum: 70, category: 60, archive: 45, creator: 40, openverse: 30, search: 20 },
  // Anything photographed in a place is tagged as showing it, so 'depicts' says little. Its maps and category say more.
  place: { wikidata: 100, wikipedia: 96, 'museum-id': 90, category: 70, archive: 60, search: 50, openverse: 45, museum: 40, depicts: 30, creator: 20 },
  other: { 'museum-id': 100, wikidata: 100, wikipedia: 96, depicts: 80, museum: 60, category: 60, archive: 50, creator: 50, openverse: 30, search: 20 },
};

export function score(c: Candidate, kind: SubjectKind): number {
  let s = BASE[kind][c.matchedBy];
  const text = `${c.title} ${c.description} ${c.tags ?? ''}`;
  if (kind === 'person') {
    if (ABOUT_NOT_OF.test(text)) s -= 70; // below even the name search
    else if (PERSON_HINT.test(text)) s += 8;
  }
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
  if (/place|building|institution|city|country|region|site/i.test(t)) return 'place';
  return 'other';
}
