import { licenceClass, shortLicence } from '../licence.ts';
import type { Candidate, Fetcher, MatchSource, Pager, Subject } from '../types.ts';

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
    .replace(/\[\d+\]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;·-]+|[\s,;·-]+$/g, '')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** "2008-01-02 16:24:49" → "2008-01-02". Keep free text such as "about 1900". */
export function cleanDate(text: string): string {
  const m = text.match(/^(\d{4}-\d{2}-\d{2})[ T]\d/);
  return m ? m[1] : text;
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
    date: cleanDate(plainText(meta(ext, 'DateTimeOriginal'), 40)),
    licence: shortLicence(plainText(rawLicence, 80)),
    licenceClass: licenceClass(plainText(rawLicence, 80)),
    licenceUrl: meta(ext, 'LicenseUrl'),
    attributionRequired: meta(ext, 'AttributionRequired') === 'true',
    sourcePage: str(info.descriptionurl),
    institution: /own work/i.test(creditText) ? '' : creditText,
    credit: '',
    artworkRights: '',
    description: plainText(meta(ext, 'ImageDescription'), 300),
    tags: (Array.isArray(p.categories) ? p.categories : []).map((cat) => str(obj(cat).title).replace(/^Category:/, '')).join(' · '),
    wikidata,
  };
}

function pagesOf(response: unknown): unknown[] {
  const pages = obj(obj(response).query).pages;
  return Array.isArray(pages) ? pages : [];
}

const INFO_PARAMS = { prop: 'imageinfo|categories', clshow: '!hidden', cllimit: 'max', iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(THUMB_WIDTH), iiextmetadatafilter: 'LicenseShortName|License|LicenseUrl|Artist|Credit|DateTimeOriginal|ObjectName|AttributionRequired|ImageDescription' };

export async function commonsFiles(get: Fetcher, names: string[], matchedBy: MatchSource, wikidata = '', api = COMMONS_API): Promise<Candidate[]> {
  if (names.length === 0) return [];
  const titles = names.map(fileTitle).join('|');
  const res = await get(query(api, { action: 'query', titles, ...INFO_PARAMS }));
  return pagesOf(res).map((p) => candidateFromCommons(p, matchedBy, wikidata)).filter((c): c is Candidate => c !== null);
}

function ordered(res: unknown, matchedBy: MatchSource, wikidata = ''): Candidate[] {
  return pagesOf(res)
    .sort((a, b) => Number(obj(a).index) - Number(obj(b).index))
    .map((p) => candidateFromCommons(p, matchedBy, wikidata))
    .filter((c): c is Candidate => c !== null);
}

export async function commonsSearch(get: Fetcher, text: string, limit = 24, matchedBy: MatchSource = 'search', wikidata = ''): Promise<Candidate[]> {
  if (!text.trim()) return [];
  const res = await get(query(COMMONS_API, {
    action: 'query', generator: 'search', gsrsearch: `${text} filetype:bitmap|drawing`, gsrnamespace: '6', gsrlimit: String(limit), ...INFO_PARAMS,
  }));
  return ordered(res, matchedBy, wikidata);
}

/** Files in a Commons category, such as the one Wikidata names for a person or work. */
export async function commonsCategory(get: Fetcher, category: string, limit = 24, wikidata = ''): Promise<Candidate[]> {
  if (!category.trim()) return [];
  const res = await get(query(COMMONS_API, {
    action: 'query', generator: 'categorymembers', gcmtitle: `Category:${category.replace(/^Category:/i, '')}`, gcmtype: 'file', gcmlimit: String(limit), ...INFO_PARAMS,
  }));
  return pagesOf(res).map((p) => candidateFromCommons(p, 'category', wikidata)).filter((c): c is Candidate => c !== null);
}

/** One Commons listing read a page at a time, for infinite scroll. Shares a seen set so pages never repeat images. */
export class CommonsPager implements Pager {
  readonly label = 'Wikimedia Commons';
  done = false;
  private cont: Record<string, string> | null = null;
  private get: Fetcher;
  private params: Record<string, string>;
  readonly matchedBy: MatchSource;
  private seen: Set<string>;
  private wikidata: string;
  constructor(get: Fetcher, params: Record<string, string>, matchedBy: MatchSource, seen: Set<string>, wikidata = '') {
    this.get = get; this.params = params; this.matchedBy = matchedBy; this.seen = seen; this.wikidata = wikidata;
  }

  async next(): Promise<Candidate[]> {
    if (this.done) return [];
    const res = obj(await this.get(query(COMMONS_API, { action: 'query', ...this.params, ...INFO_PARAMS, ...(this.cont ?? {}) })));
    const cont = obj(res.continue);
    const keys = Object.keys(cont);
    this.cont = keys.length ? Object.fromEntries(keys.map((k) => [k, str(cont[k])])) : null;
    if (!this.cont) this.done = true;
    const out: Candidate[] = [];
    for (const c of ordered(res, this.matchedBy, this.wikidata)) if (!this.seen.has(c.id)) { this.seen.add(c.id); out.push(c); }
    return out;
  }
}

const searchParams = (text: string, limit: number) => ({ generator: 'search', gsrsearch: `${text} filetype:bitmap|drawing`, gsrnamespace: '6', gsrlimit: String(limit) });
const categoryParams = (category: string, limit: number) => ({ generator: 'categorymembers', gcmtitle: `Category:${category.replace(/^Category:/i, '')}`, gcmtype: 'file', gcmlimit: String(limit) });

function claimValues(claims: Json, property: string): string[] {
  const list = claims[property];
  if (!Array.isArray(list)) return [];
  return list.map((c) => str(obj(obj(obj(c).mainsnak).datavalue).value)).filter(Boolean);
}

/** Image files (P18) and Commons category (P373) for a Wikidata item. */
export interface WikidataItem { images: string[]; category: string; human: boolean; made: boolean; metId: string; aicId: string; types: string[]; occupations: string[]; located: boolean; dated: boolean }
export const NO_ITEM: WikidataItem = { images: [], category: '', human: false, made: false, metId: '', aicId: '', types: [], occupations: [], located: false, dated: false };

/** Image files (P18), Commons category (P373), whether it is a human (P31 = Q5) or a made thing (P170 creator), and museum IDs: the Met (P3634) and the Art Institute of Chicago (P4610). */
export async function wikidataItem(get: Fetcher, qid: string): Promise<WikidataItem> {
  if (!/^Q\d+$/.test(qid)) return NO_ITEM;
  const res = await get(query(WIKIDATA_API, { action: 'wbgetclaims', entity: qid }));
  const claims = obj(obj(res).claims);
  const ids = (prop: string) => (Array.isArray(claims[prop]) ? claims[prop] : []).map((c) => str(obj(obj(obj(obj(c).mainsnak).datavalue).value).id)).filter(Boolean);
  const has = (prop: string) => Array.isArray(claims[prop]) && claims[prop].length > 0;
  const types = ids('P31');
  const human = types.includes('Q5');
  return {
    types,
    occupations: ids('P106'),
    located: has('P625'),
    dated: has('P580') || has('P585') || has('P571'),
    // P18 image, then for places the locator map (P242) and flag (P41).
    images: [...claimValues(claims, 'P18'), ...(human ? [] : [...claimValues(claims, 'P242').slice(0, 1), ...claimValues(claims, 'P41').slice(0, 1)])],
    category: claimValues(claims, 'P373')[0] ?? '',
    human,
    made: Array.isArray(claims.P170) && claims.P170.length > 0,
    metId: claimValues(claims, 'P3634')[0] ?? '',
    aicId: claimValues(claims, 'P4610')[0] ?? '',
  };
}

/** The lead image and Wikidata ID of a Wikipedia article. Non-free local files are dropped later, because they are not on Commons. */
export async function wikipediaPage(get: Fetcher, lang: string, title: string): Promise<{ image: string; wikidata: string }> {
  if (!title.trim()) return { image: '', wikidata: '' };
  const api = `https://${lang || 'en'}.wikipedia.org/w/api.php`;
  const res = await get(query(api, { action: 'query', titles: title, redirects: '1', prop: 'pageimages|pageprops', piprop: 'name', pilicense: 'any', ppprop: 'wikibase_item' }));
  const page = obj(pagesOf(res)[0]);
  return { image: str(page.pageimage), wikidata: str(obj(page.pageprops).wikibase_item) };
}

/**
 * search: 'always' runs the text search, 'auto' only when the note's own matches found fewer than three images
 * (a name search for a person mostly returns streets and trams named after them), 'never' skips it.
 */
export interface FindOptions { lang: string; limit: number; query?: string; search: 'always' | 'auto' | 'never'; deep?: boolean; onProgress?: (stage: Stage, found: Candidate[]) => void; onItem?: (qid: string, item: WikidataItem) => void }

export type Stage = 'wikipedia' | 'wikidata' | 'depicts' | 'creator' | 'category' | 'search';

export interface FindResult { candidates: Candidate[]; wikidata: string; notes: string[]; searched: boolean; more: Pager[]; item: WikidataItem }

/**
 * Strongest evidence first: the note's Wikidata image, its Wikipedia lead image, then Commons files
 * that structured data says show the subject or were made by it, its Commons category, and last a text search.
 * The note's own matches always come first, even when the user types a query.
 */
export async function findCandidates(get: Fetcher, subject: Subject, opts: FindOptions): Promise<FindResult> {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  const notes: string[] = [];
  const add = (list: Candidate[]) => { for (const c of list) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); } };
  const done = (stage: Stage) => opts.onProgress?.(stage, [...out]);
  const safe = async <T>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);
  const deep = opts.deep ?? true;
  let qid = subject.wikidata;
  const typed = opts.query?.trim() ?? '';
  // Typing the note's own title is not a new query.
  const manual = typed.toLowerCase() === subject.title.trim().toLowerCase() ? '' : typed;

  const wpTitle = subject.wikipediaTitle || subject.title;
  const page = await safe(wikipediaPage(get, subject.wikipediaLang || opts.lang, wpTitle), { image: '', wikidata: '' });
  if (!qid && page.wikidata) qid = page.wikidata;

  const item = qid ? await safe(wikidataItem(get, qid), NO_ITEM) : NO_ITEM;
  opts.onItem?.(qid, item);
  add(await safe(commonsFiles(get, item.images, 'wikidata', qid), []));
  done('wikidata');
  if (page.image) {
    let lead = await safe(commonsFiles(get, [page.image], 'wikipedia', qid), []);
    if (lead.length === 0) {
      // Not on Commons: a file uploaded to Wikipedia itself, usually under fair use. Read its own terms.
      const wpApi = `https://${subject.wikipediaLang || opts.lang || 'en'}.wikipedia.org/w/api.php`;
      lead = (await safe(commonsFiles(get, [page.image], 'wikipedia', qid, wpApi), [])).map((c) => ({
        ...c,
        provider: 'wikipedia',
        licence: c.licenceClass === 'unknown' ? 'Non-free' : c.licence,
        licenceClass: c.licenceClass === 'unknown' ? 'restricted' as const : c.licenceClass,
      }));
      if (lead.some((c) => c.licenceClass === 'restricted' || c.licenceClass === 'other')) {
        notes.push('The Wikipedia image is non-free. Turn on Non-commercial and non-free to see it.');
      }
    }
    add(lead);
  }
  done('wikipedia');
  const pagers: CommonsPager[] = [];
  // Pagers mark what they return as seen, so their results go straight in.
  const firstPage = async (pager: CommonsPager, stage: Stage) => { pagers.push(pager); out.push(...await safe(pager.next(), [])); done(stage); };
  if (deep && qid) {
    await firstPage(new CommonsPager(get, searchParams(`haswbstatement:P180=${qid}`, opts.limit), 'depicts', seen, qid), 'depicts');
    if (item.category) await firstPage(new CommonsPager(get, categoryParams(item.category, opts.limit), 'category', seen, qid), 'category');
    await firstPage(new CommonsPager(get, searchParams(`haswbstatement:P170=${qid}`, opts.limit), 'creator', seen, qid), 'creator');
  }
  let searched = false;
  const text = manual || (opts.search === 'always' || (opts.search === 'auto' && out.length < 3) ? [`"${subject.title}"`, ...subject.makers.slice(0, 1)].join(' ') : '');
  if (text) {
    const pager = new CommonsPager(get, searchParams(text, opts.limit), 'search', seen);
    pagers.push(pager);
    out.push(...(manual ? await pager.next() : await safe(pager.next(), [])));
    searched = true;
  }
  if (searched) done('search');
  return { candidates: out, wikidata: qid, notes, searched, more: pagers.filter((p) => !p.done), item };
}
