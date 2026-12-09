import { profileFromNote } from './profile.ts';
import { kindFromType } from './rank.ts';
import type { Subject } from './types.ts';

function first(value: unknown): string {
  if (Array.isArray(value)) return first(value[0]);
  return typeof value === 'string' ? value : '';
}

/** "[[Georg Muche]]" or "[[People/Georg Muche|Muche]]" → "Georg Muche" */
export function linkText(value: string): string {
  const m = value.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/);
  if (!m) return value.trim();
  return m[1].split('/').pop()!.trim();
}

export function parseWikipediaUrl(url: string): { lang: string; title: string } | null {
  const m = url.match(/^https?:\/\/([a-z-]+)\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i);
  if (!m) return null;
  return { lang: m[1].toLowerCase(), title: decodeURIComponent(m[2]).replace(/_/g, ' ') };
}

export function parseQid(value: string): string {
  const m = value.match(/Q\d+/);
  return m ? m[0] : '';
}

/** Read what a note already knows about its subject. */
export function subjectFrom(basename: string, fm: Record<string, unknown> | undefined, wikidataProperty: string): Subject {
  const data = fm ?? {};
  const urls = ['wikipedia', 'url', 'source'].map((k) => first(data[k])).filter(Boolean);
  const wp = urls.map(parseWikipediaUrl).find((x) => x !== null) ?? null;
  const makersRaw = data.makers ?? data.creator ?? data.author;
  const makers = (Array.isArray(makersRaw) ? makersRaw : [makersRaw]).map(first).filter(Boolean).map(linkText);
  return {
    title: basename,
    wikidata: parseQid(first(data[wikidataProperty])),
    wikipediaTitle: wp?.title ?? '',
    wikipediaLang: wp?.lang ?? '',
    makers,
    kind: kindFromType(data.type),
    hint: profileFromNote(fm),
  };
}
