import type { SubjectKind } from './rank.ts';
import type { SourceId } from './providers/museums.ts';
import type { WikidataItem } from './providers/wikimedia.ts';

/** What a note is about, as far as choosing sources goes. */
export type Profile = 'person' | 'artist' | 'artwork' | 'media' | 'history' | 'place' | 'other';

/** Where each kind of subject is best pictured. A typed search ignores this and asks every source. */
export const ROUTES: Record<Profile, SourceId[]> = {
  // Photographs of people live in archives and photo libraries, not art museums.
  person: ['loc', 'openverse', 'smithsonian', 'europeana'],
  // An artist's work is the picture, so the museums come in.
  artist: ['aic', 'met', 'cleveland', 'smk', 'rijks', 'harvard', 'smithsonian', 'europeana', 'openverse', 'loc'],
  artwork: ['aic', 'met', 'cleveland', 'smk', 'rijks', 'harvard', 'smithsonian', 'europeana'],
  media: ['openverse', 'loc', 'europeana'],
  history: ['met', 'europeana', 'loc', 'smithsonian', 'openverse'],
  place: ['loc', 'openverse', 'europeana', 'smithsonian'],
  other: ['aic', 'met', 'cleveland', 'smk', 'rijks', 'loc', 'openverse', 'smithsonian', 'europeana', 'harvard'],
};

export function rankKind(p: Profile): SubjectKind {
  if (p === 'person' || p === 'artist') return 'person';
  if (p === 'artwork' || p === 'media') return 'work';
  if (p === 'place') return 'place';
  return 'other';
}

const ART_DISCIPLINE = /\bart\b|visual|design|textile|weav|paint|sculpt|photograph|architect|typograph|illustrat|craft|print|ceramic|drawing|graphic/i;

/** From the note's own properties, such as Atlas's type and disciplines. Empty when the note says nothing useful. */
export function profileFromNote(fm: Record<string, unknown> | undefined): Profile | '' {
  const d = fm ?? {};
  const type = String(Array.isArray(d.type) ? d.type[0] : d.type ?? '').toLowerCase().trim();
  if (!type) return '';
  if (/^(person|people)$/.test(type)) {
    const disciplines = (Array.isArray(d.disciplines) ? d.disciplines : [d.disciplines]).map(String).join(' ');
    return ART_DISCIPLINE.test(disciplines) ? 'artist' : 'person';
  }
  if (/artwork|object|photograph|graphic|typeface|painting|sculpture|print|textile|poster|chair|furniture|manuscript|artefact|artifact/.test(type)) return 'artwork';
  if (/book|film|music|album|song|novel|poem|play/.test(type)) return 'media';
  if (/event|civili[sz]ation|era|period|movement|war|battle|theme|history|dynasty/.test(type)) return 'history';
  if (/place|building|institution|city|country|region|site|museum|school/.test(type)) return 'place';
  return '';
}

const ARTIST_JOBS = new Set([
  'Q483501', 'Q1028181', 'Q3391743', 'Q1281618', 'Q33231', 'Q5322166', 'Q627325', 'Q42973', 'Q644687', 'Q11569986', 'Q15296811', 'Q10862983', 'Q2259451', 'Q7541856', 'Q1925963',
]);
const ARTWORK = new Set(['Q3305213', 'Q860861', 'Q838948', 'Q125191', 'Q11060274', 'Q93184', 'Q4502142', 'Q15711026', 'Q179700', 'Q1278452']);
const MEDIA = new Set(['Q11424', 'Q571', 'Q7725634', 'Q482994', 'Q105543609', 'Q7366', 'Q47461344', 'Q5398426']);
const HISTORY = new Set(['Q198', 'Q178561', 'Q11514315', 'Q1190554', 'Q8432', 'Q968159', 'Q465299', 'Q164950', 'Q3024240', 'Q645883', 'Q180684']);

/** From Wikidata: instance of (P31), occupation (P106), coordinates (P625), dates. */
export function profileFromItem(item: WikidataItem): Profile {
  if (item.human) return item.occupations.some((o) => ARTIST_JOBS.has(o)) ? 'artist' : 'person';
  if (item.types.some((t) => ARTWORK.has(t)) || item.metId || item.aicId) return 'artwork';
  if (item.types.some((t) => MEDIA.has(t))) return 'media';
  if (item.types.some((t) => HISTORY.has(t))) return 'history';
  if (item.located) return 'place';
  if (item.made) return 'artwork';
  if (item.dated) return 'history';
  return 'other';
}
