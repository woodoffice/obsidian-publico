import { licenceClass, shortLicence } from '../licence.ts';
import type { Candidate, Fetcher, MatchSource, Subject } from '../types.ts';

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const THUMB_WIDTH = 480;

type Json = Record<string, unknown>;

function obj(value: unknown): Json {
  return value && typeof value === 'object' ? value as Json : {};
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function query(base: string, params: Record<string, string>): string {
  const all = { format: 'json', formatversion: '2', origin: '*', ...params };
  return `${base}?${new URLSearchParams(all).toString()}`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** Commons metadata arrives as HTML fragments. Keep the words. */
export function plainText(html: string, max = 240): string {
  const text = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? (e.startsWith('#') ? String.fromCharCode(Number(e.slice(1))) : m))
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function meta(ext: Json, key: string): string {
  return str(obj(ext[key]).value);
}

export function fileTitle(name: string): string {
  const bare = decodeURIComponent(name.replace(/^.*\/wiki\//, '')).replace(/^(File|Image):/i, '').replace(/_/g, ' ').trim();
  return `File:${bare}`;
}

/** Turn one Commons page (formatversion 2) into a candidate. Returns null for missing or non-image pages. */
export function candidateFromCommons(page: unknown, matchedBy: MatchSource, wikidata = ''): Candidate | null {
  const p = obj(page);
  if (p.missing || p.invalid) return null;
  const infos = p.imageinfo;
  const info = obj(Array.isArray(infos) ? infos[0] : undefined);
  const url = str(info.url);
  const mime = str(info.mime);
  if (!url || !mime.startsWith('image/')) return null;
  const ext = obj(info.extmetadata);
  const rawLicence = meta(ext, 'LicenseShortName') || meta(ext, 'License');
  const creditText = plainText(meta(ext, 'Credit'));
  const title = plainText(meta(ext, 'ObjectName')) || str(p.title).replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '');
  return {
    provider: 'commons',
    matchedBy,
    id: str(p.title),
    title,
    thumbUrl: str(info.thumburl) || url,
    originalUrl: url,
    width: Number(info.width) || 0,
    height: Number(info.height) || 0,
    mime,
    bytes: Number(info.size) || 0,
    creator: plainText(meta(ext, 'Artist'), 120),
    date: plainText(meta(ext, 'DateTimeOriginal'), 40),
    licence: shortLicence(plainText(rawLicence, 80)),
    licenceClass: licenceClass(plainText(rawLicence, 80)),
    licenceUrl: meta(ext, 'LicenseUrl'),
    attributionRequired: meta(ext, 'AttributionRequired') === 'true',
    sourcePage: str(info.descriptionurl),
    institution: /own work/i.test(creditText) ? '' : creditText,
    credit: '',
    artworkRights: '',
    description: plainText(meta(ext, 'ImageDescription'), 300),
    wikidata,
  };
}

function pagesOf(response: unknown): unknown[] {
  const pages = obj(obj(response).query).pages;
  return Array.isArray(pages) ? pages : [];
}

const INFO_PARAMS = { prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(THUMB_WIDTH), iiextmetadatafilter: 'LicenseShortName|License|LicenseUrl|Artist|Credit|DateTimeOriginal|ObjectName|AttributionRequired|ImageDescription' };

export async function commonsFiles(get: Fetcher, names: string[], matchedBy: MatchSource, wikidata = ''): Promise<Candidate[]> {
  if (names.length === 0) return [];
  const titles = names.map(fileTitle).join('|');
  const res = await get(query(COMMONS_API, { action: 'query', titles, ...INFO_PARAMS }));
  return pagesOf(res).map((p) => candidateFromCommons(p, matchedBy, wikidata)).filter((c): c is Candidate => c !== null);
}

export async function commonsSearch(get: Fetcher, text: string, limit = 24): Promise<Candidate[]> {
  if (!text.trim()) return [];
  const res = await get(query(COMMONS_API, {
    action: 'query', generator: 'search', gsrsearch: `${text} filetype:bitmap|drawing`, gsrnamespace: '6', gsrlimit: String(limit), ...INFO_PARAMS,
  }));
  return pagesOf(res)
    .sort((a, b) => Number(obj(a).index) - Number(obj(b).index))
    .map((p) => candidateFromCommons(p, 'search'))
    .filter((c): c is Candidate => c !== null);
}

/** P18 image file names for a Wikidata item. */
export async function wikidataImages(get: Fetcher, qid: string): Promise<string[]> {
  if (!/^Q\d+$/.test(qid)) return [];
  const res = await get(query(WIKIDATA_API, { action: 'wbgetclaims', entity: qid, property: 'P18' }));
  const claims = obj(obj(res).claims).P18;
  if (!Array.isArray(claims)) return [];
  return claims.map((c) => str(obj(obj(obj(c).mainsnak).datavalue).value)).filter(Boolean);
}

/** The lead image and Wikidata ID of a Wikipedia article. Non-free local files are dropped later, because they are not on Commons. */
export async function wikipediaPage(get: Fetcher, lang: string, title: string): Promise<{ image: string; wikidata: string }> {
  if (!title.trim()) return { image: '', wikidata: '' };
  const api = `https://${lang || 'en'}.wikipedia.org/w/api.php`;
  const res = await get(query(api, { action: 'query', titles: title, redirects: '1', prop: 'pageimages|pageprops', piprop: 'name', ppprop: 'wikibase_item' }));
  const page = obj(pagesOf(res)[0]);
  return { image: str(page.pageimage), wikidata: str(obj(page.pageprops).wikibase_item) };
}

export interface FindOptions { lang: string; limit: number; query?: string; search: boolean }

/** Strongest evidence first: the note's Wikidata item, then its Wikipedia article, then a Commons search. */
export async function findCandidates(get: Fetcher, subject: Subject, opts: FindOptions): Promise<{ candidates: Candidate[]; wikidata: string }> {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  const add = (list: Candidate[]) => { for (const c of list) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); } };
  let qid = subject.wikidata;
  const manual = opts.query?.trim();

  if (!manual) {
    if (qid) add(await commonsFiles(get, await wikidataImages(get, qid), 'wikidata', qid));
    const wpTitle = subject.wikipediaTitle || subject.title;
    const page = await wikipediaPage(get, subject.wikipediaLang || opts.lang, wpTitle).catch(() => ({ image: '', wikidata: '' }));
    if (!qid && page.wikidata) {
      qid = page.wikidata;
      add(await commonsFiles(get, await wikidataImages(get, qid), 'wikidata', qid));
    }
    if (page.image) add(await commonsFiles(get, [page.image], 'wikipedia', qid));
  }
  if (opts.search || manual) {
    const text = manual || [subject.title, ...subject.makers.slice(0, 1)].join(' ');
    add(await commonsSearch(get, text, opts.limit));
  }
  return { candidates: out, wikidata: qid };
}
