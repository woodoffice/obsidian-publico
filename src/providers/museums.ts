import { licenceClass, shortLicence } from '../licence.ts';
import type { Candidate, Fetcher, LicenceClass, MatchSource, Pager } from '../types.ts';

/**
 * Museums, archives and Openverse. Each source turns its own records into candidates and reads its results
 * a page at a time. Parsing is defensive: a field a museum leaves out becomes an empty string, never an error.
 */

export type SourceId = 'aic' | 'met' | 'cleveland' | 'smk' | 'rijks' | 'loc' | 'openverse' | 'smithsonian' | 'europeana' | 'harvard';
export type KeyedSource = 'smithsonian' | 'europeana' | 'harvard';

export const SOURCE_INFO: Record<SourceId, { name: string; desc: string; key?: boolean }> = {
  aic: { name: 'Art Institute of Chicago', desc: 'Paintings, prints, photographs and design. Public-domain works are CC0.' },
  met: { name: 'The Met', desc: 'Art and objects from every period. Only public-domain images (CC0).' },
  cleveland: { name: 'Cleveland Museum of Art', desc: 'Open access collection. Public-domain works are CC0.' },
  smk: { name: 'SMK, National Gallery of Denmark', desc: 'European art, mostly public domain.' },
  rijks: { name: 'Rijksmuseum', desc: 'Dutch art and history. Public-domain works are free to use.' },
  loc: { name: 'Library of Congress', desc: 'Historic photographs and prints. Rights vary, so they count as unverified.' },
  openverse: { name: 'Openverse', desc: 'Openly licensed images from Flickr, museums and other sites.' },
  smithsonian: { name: 'Smithsonian', desc: 'Needs a free api.data.gov key.', key: true },
  europeana: { name: 'Europeana', desc: 'European museums, libraries and archives. Needs a free Europeana key.', key: true },
  harvard: { name: 'Harvard Art Museums', desc: 'Needs a free Harvard Art Museums key. Images are for non-commercial use.', key: true },
};

export const SOURCE_IDS = Object.keys(SOURCE_INFO) as SourceId[];
export const KEYED: KeyedSource[] = ['smithsonian', 'europeana', 'harvard'];

const PAGE = 20;
const IIIF_THUMB = '480,';
const IIIF_FULL = '!2048,2048';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0);
const first = (v: unknown): string => str(arr(v)[0]);
const qs = (params: Record<string, string | number>) => new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();

function base(provider: string, matchedBy: MatchSource, id: string): Candidate {
  return {
    provider, matchedBy, id, title: '', thumbUrl: '', originalUrl: '', width: 0, height: 0, mime: 'image/jpeg', bytes: 0,
    creator: '', date: '', licence: 'unverified', licenceClass: 'unknown', licenceUrl: '', attributionRequired: false,
    sourcePage: '', institution: provider, credit: '', artworkRights: '', description: '', wikidata: '',
  };
}

function lic(c: Candidate, licence: string, cls?: LicenceClass, url = ''): Candidate {
  c.licence = licence;
  c.licenceClass = cls ?? licenceClass(licence);
  c.licenceUrl = url;
  return c;
}

const valid = (c: Candidate | null): c is Candidate => !!c && !!c.thumbUrl && !!c.originalUrl;

/** A pager over numbered pages. fetchPage returns the page's candidates and whether more pages exist. */
class PagedSource implements Pager {
  done = false;
  private page = 0;
  readonly label: string;
  readonly matchedBy: MatchSource;
  private seen: Set<string>;
  private fetchPage: (page: number) => Promise<{ items: Candidate[]; more: boolean }>;
  constructor(label: string, matchedBy: MatchSource, seen: Set<string>, fetchPage: (page: number) => Promise<{ items: Candidate[]; more: boolean }>) {
    this.label = label; this.matchedBy = matchedBy; this.seen = seen; this.fetchPage = fetchPage;
  }

  async next(): Promise<Candidate[]> {
    if (this.done) return [];
    const { items, more } = await this.fetchPage(this.page++);
    if (!more || this.page > 25) this.done = true;
    const out: Candidate[] = [];
    for (const c of items) if (!this.seen.has(c.id)) { this.seen.add(c.id); out.push(c); }
    return out;
  }
}

/* Art Institute of Chicago. IIIF images; public-domain works are CC0. */

const AIC = 'https://api.artic.edu/api/v1/artworks';
const AIC_FIELDS = 'id,title,artist_display,artist_title,date_display,image_id,is_public_domain,thumbnail,credit_line';

export function aicCandidate(rec: unknown, iiif: string, matchedBy: MatchSource): Candidate | null {
  const r = obj(rec);
  const imageId = str(r.image_id);
  if (!imageId) return null;
  const c = base('Art Institute of Chicago', matchedBy, `aic:${str(r.id)}`);
  const root = `${iiif || 'https://www.artic.edu/iiif/2'}/${imageId}`;
  c.title = str(r.title);
  c.creator = str(r.artist_title) || str(r.artist_display).split('\n')[0];
  c.date = str(r.date_display);
  // The museum's image server answers its documented sizes only: 843 wide for everything, 1686 for public-domain works.
  c.thumbUrl = `${root}/full/843,/0/default.jpg`;
  c.originalUrl = `${root}/full/${r.is_public_domain === true ? '1686' : '843'},/0/default.jpg`;
  const t = obj(r.thumbnail);
  c.width = num(t.width);
  c.height = num(t.height);
  c.description = str(t.alt_text);
  c.sourcePage = `https://www.artic.edu/artworks/${str(r.id)}`;
  return r.is_public_domain === true ? lic(c, 'CC0 1.0', 'cc0', 'https://creativecommons.org/publicdomain/zero/1.0/') : lic(c, 'In copyright', 'restricted');
}

export function aicPager(get: Fetcher, text: string, seen: Set<string>): Pager {
  return new PagedSource('Art Institute of Chicago', 'museum', seen, async (page) => {
    const res = obj(await get(`${AIC}/search?${qs({ q: text, fields: AIC_FIELDS, limit: PAGE, page: page + 1 })}`));
    const iiif = str(obj(res.config).iiif_url);
    const items = arr(res.data).map((r) => aicCandidate(r, iiif, 'museum')).filter(valid);
    const p = obj(res.pagination);
    return { items, more: num(p.current_page) < num(p.total_pages) };
  });
}

export async function aicById(get: Fetcher, id: string): Promise<Candidate[]> {
  const res = obj(await get(`${AIC}/${encodeURIComponent(id)}?${qs({ fields: AIC_FIELDS })}`));
  const c = aicCandidate(res.data, str(obj(res.config).iiif_url), 'museum-id');
  return valid(c) ? [c] : [];
}

/* The Met. Search returns IDs; each object is a separate request. Only public-domain objects carry images. */

const MET = 'https://collectionapi.metmuseum.org/public/collection/v1';

export function metCandidate(rec: unknown, matchedBy: MatchSource): Candidate | null {
  const r = obj(rec);
  const full = str(r.primaryImage);
  if (!full) return null;
  const c = base('The Met', matchedBy, `met:${str(r.objectID)}`);
  c.title = str(r.title);
  c.creator = str(r.artistDisplayName);
  c.date = str(r.objectDate);
  c.thumbUrl = str(r.primaryImageSmall) || full;
  c.originalUrl = full;
  c.sourcePage = str(r.objectURL);
  c.credit = '';
  return r.isPublicDomain === true ? lic(c, 'CC0 1.0', 'cc0', 'https://creativecommons.org/publicdomain/zero/1.0/') : lic(c, 'In copyright', 'restricted');
}

export function metPager(get: Fetcher, text: string, seen: Set<string>): Pager {
  let ids: number[] | null = null;
  return new PagedSource('The Met', 'museum', seen, async (page) => {
    if (!ids) {
      const res = obj(await get(`${MET}/search?${qs({ hasImages: 'true', q: text })}`));
      ids = arr(res.objectIDs).map(num).filter(Boolean);
    }
    const size = 12;
    const slice = ids.slice(page * size, page * size + size);
    const recs = await Promise.all(slice.map((id) => get(`${MET}/objects/${id}`).catch(() => null)));
    return { items: recs.map((r) => metCandidate(r, 'museum')).filter(valid), more: (page + 1) * size < ids.length };
  });
}

export async function metById(get: Fetcher, id: string): Promise<Candidate[]> {
  const c = metCandidate(await get(`${MET}/objects/${encodeURIComponent(id)}`), 'museum-id');
  return valid(c) ? [c] : [];
}

/* Cleveland Museum of Art. */

export function clevelandCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  const images = obj(r.images);
  const web = obj(images.web);
  const print = obj(images.print);
  if (!str(web.url)) return null;
  const c = base('Cleveland Museum of Art', 'museum', `cma:${str(r.id)}`);
  c.title = str(r.title);
  c.creator = str(obj(arr(r.creators)[0]).description).replace(/\s*\(.*$/, '');
  c.date = str(r.creation_date);
  c.thumbUrl = str(web.url);
  c.originalUrl = str(print.url) || str(web.url);
  c.width = num(print.width) || num(web.width);
  c.height = num(print.height) || num(web.height);
  c.sourcePage = str(r.url);
  return /cc0/i.test(str(r.share_license_status)) ? lic(c, 'CC0 1.0', 'cc0', 'https://creativecommons.org/publicdomain/zero/1.0/') : lic(c, 'In copyright', 'restricted');
}

export function clevelandPager(get: Fetcher, text: string, seen: Set<string>): Pager {
  return new PagedSource('Cleveland Museum of Art', 'museum', seen, async (page) => {
    const res = obj(await get(`https://openaccess-api.clevelandart.org/api/artworks/?${qs({ q: text, has_image: 1, limit: PAGE, skip: page * PAGE })}`));
    const total = num(obj(res.info).total);
    return { items: arr(res.data).map(clevelandCandidate).filter(valid), more: (page + 1) * PAGE < total };
  });
}

/* SMK, National Gallery of Denmark. */

export function smkCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  const thumb = str(r.image_thumbnail);
  if (!thumb) return null;
  const objNo = str(r.object_number);
  const c = base('SMK', 'museum', `smk:${objNo || str(r.id)}`);
  c.title = str(obj(arr(r.titles)[0]).title);
  c.creator = str(obj(arr(r.production)[0]).creator);
  c.date = str(obj(arr(r.production_date)[0]).period);
  c.thumbUrl = thumb;
  const iiif = str(r.image_iiif_id);
  c.originalUrl = iiif ? `${iiif}/full/${IIIF_FULL}/0/default.jpg` : str(r.image_native) || thumb;
  c.width = num(r.image_width);
  c.height = num(r.image_height);
  c.sourcePage = str(r.frontend_url) || (objNo ? `https://open.smk.dk/artwork/image/${encodeURIComponent(objNo)}` : '');
  return r.public_domain === true ? lic(c, 'Public domain', 'pd') : lic(c, 'In copyright', 'restricted');
}

export function smkPager(get: Fetcher, text: string, seen: Set<string>): Pager {
  return new PagedSource('SMK', 'museum', seen, async (page) => {
    const res = obj(await get(`https://api.smk.dk/api/v1/art/search/?${qs({ keys: text, offset: page * PAGE, rows: PAGE, filters: '[has_image:true]', lang: 'en' })}`));
    return { items: arr(res.items).map(smkCandidate).filter(valid), more: (page + 1) * PAGE < num(res.found) };
  });
}

/* Rijksmuseum. The search returns object IDs in Linked Art; each object is resolved, then its image. */

const MICRIO = /https:\/\/iiif\.micr\.io\/[A-Za-z0-9]+/;

function walk(v: unknown, visit: (key: string, value: unknown) => boolean, key = ''): boolean {
  if (visit(key, v)) return true;
  if (Array.isArray(v)) return v.some((x) => walk(x, visit, key));
  if (v && typeof v === 'object') return Object.entries(v as Json).some(([k, x]) => walk(x, visit, k));
  return false;
}

function findString(v: unknown, test: RegExp): string {
  let found = '';
  walk(v, (_k, x) => { if (typeof x === 'string') { const m = x.match(test); if (m) { found = m[0]; return true; } } return false; });
  return found;
}

function linkedIds(v: unknown, keys: string[]): string[] {
  const out: string[] = [];
  walk(v, (k, x) => {
    if (keys.includes(k)) for (const e of arr(x)) { const id = str(obj(e).id) || str(e); if (id) out.push(id); }
    return false;
  });
  return out;
}

export function rijksRecord(rec: unknown, image: string, id: string): Candidate | null {
  if (!image) return null;
  const r = obj(rec);
  const c = base('Rijksmuseum', 'museum', `rijks:${id}`);
  let title = '';
  walk(r.identified_by, (_k, x) => { const o = obj(x); if (!title && o.type === 'Name' && str(o.content)) { title = str(o.content); return true; } return false; });
  c.title = title || str(r._label);
  let maker = '';
  walk(r.produced_by, (k, x) => { if (!maker && k === 'carried_out_by') { maker = str(obj(arr(x)[0])._label); return !!maker; } return false; });
  c.creator = maker;
  c.thumbUrl = `${image}/full/${IIIF_THUMB}/0/default.jpg`;
  c.originalUrl = `${image}/full/${IIIF_FULL}/0/default.jpg`;
  c.sourcePage = id.startsWith('http') ? id : `https://id.rijksmuseum.nl/${id}`;
  return lic(c, 'Public domain', 'pd');
}

async function rijksResolve(get: Fetcher, id: string): Promise<Candidate | null> {
  const num_ = id.replace(/^.*\//, '');
  const rec = await get(`https://data.rijksmuseum.nl/${num_}?_profile=la-framed`);
  let image = findString(rec, MICRIO);
  // The image sits on a visual item, then a digital object. Follow at most two links.
  let frontier = linkedIds(rec, ['shows', 'digitally_shown_by']);
  for (let depth = 0; !image && depth < 2 && frontier.length; depth++) {
    const next: string[] = [];
    for (const link of frontier.slice(0, 3)) {
      const sub = await get(link.includes('id.rijksmuseum.nl') ? `https://data.rijksmuseum.nl/${link.replace(/^.*\//, '')}?_profile=la-framed` : link).catch(() => null);
      image = findString(sub, MICRIO);
      if (image) break;
      next.push(...linkedIds(sub, ['digitally_shown_by', 'access_point']));
    }
    frontier = next;
  }
  return rijksRecord(rec, image, id);
}

export function rijksPager(get: Fetcher, text: string, seen: Set<string>, asCreator: boolean): Pager {
  let nextUrl: string | null = `https://data.rijksmuseum.nl/search/collection?${qs(asCreator ? { creator: text, imageAvailable: 'true' } : { title: text, imageAvailable: 'true' })}`;
  let queue: string[] = [];
  return new PagedSource('Rijksmuseum', 'museum', seen, async () => {
    if (queue.length < 8 && nextUrl) {
      const res = obj(await get(nextUrl));
      queue.push(...arr(res.orderedItems).map((i) => str(obj(i).id)).filter(Boolean));
      nextUrl = str(obj(res.next).id) || null;
    }
    const batch = queue.slice(0, 8);
    queue = queue.slice(8);
    const items = (await Promise.all(batch.map((id) => rijksResolve(get, id).catch(() => null)))).filter(valid);
    return { items, more: queue.length > 0 || !!nextUrl };
  });
}

/* Library of Congress. Rights vary item by item, so every image counts as unverified. */

function locSize(url: string): { w: number; h: number } {
  const m = url.match(/#h=(\d+)&w=(\d+)/);
  return m ? { h: Number(m[1]), w: Number(m[2]) } : { w: 0, h: 0 };
}

export function locCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  if (r.access_restricted === true) return null;
  const urls = arr(r.image_url).map(str).filter(Boolean);
  if (urls.length === 0) return null;
  const c = base('Library of Congress', 'archive', `loc:${str(r.id) || str(r.url)}`);
  c.title = str(r.title);
  c.creator = first(r.contributor);
  c.date = str(r.date);
  const pick = urls.find((u) => locSize(u).w >= 300) ?? urls[0];
  const big = urls[urls.length - 1];
  c.thumbUrl = pick.replace(/#.*$/, '');
  c.originalUrl = big.replace(/#.*$/, '');
  const size = locSize(big);
  c.width = size.w;
  c.height = size.h;
  c.sourcePage = str(r.url) || str(r.id);
  return lic(c, 'Rights vary', 'unknown');
}

export function locPager(get: Fetcher, text: string, seen: Set<string>): Pager {
  return new PagedSource('Library of Congress', 'archive', seen, async (page) => {
    const res = obj(await get(`https://www.loc.gov/photos/?${qs({ q: text, fo: 'json', c: PAGE, sp: page + 1 })}`));
    return { items: arr(res.results).map(locCandidate).filter(valid), more: !!obj(res.pagination).next };
  });
}

/* Openverse. Creative Commons images gathered from Flickr, museums and other sites. Wikimedia is left out: Publico asks Commons directly. */

export function openverseLicence(code: string, version: string): string {
  const c = code.toLowerCase();
  if (c === 'cc0') return 'CC0 1.0';
  if (c === 'pdm') return 'Public domain';
  if (c.startsWith('by')) return `CC ${c.toUpperCase()}${version ? ` ${version}` : ''}`;
  return c || 'unverified';
}

export function openverseCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  const url = str(r.url);
  if (!url) return null;
  const c = base(str(r.source) ? `Openverse, ${str(r.source)}` : 'Openverse', 'openverse', `ov:${str(r.id)}`);
  c.title = str(r.title);
  c.creator = str(r.creator);
  c.thumbUrl = str(r.thumbnail) || url;
  c.originalUrl = url;
  c.width = num(r.width);
  c.height = num(r.height);
  c.sourcePage = str(r.foreign_landing_url);
  c.institution = '';
  c.attributionRequired = !/^(cc0|pdm)$/i.test(str(r.license));
  const l = openverseLicence(str(r.license), str(r.license_version));
  return lic(c, shortLicence(l), licenceClass(l), str(r.license_url));
}

export function openversePager(get: Fetcher, text: string, seen: Set<string>): Pager {
  return new PagedSource('Openverse', 'openverse', seen, async (page) => {
    const res = obj(await get(`https://api.openverse.org/v1/images/?${qs({ q: text, page_size: PAGE, page: page + 1, excluded_source: 'wikimedia', mature: 'false' })}`));
    return { items: arr(res.results).map(openverseCandidate).filter(valid), more: page + 1 < num(res.page_count) };
  });
}

/* Smithsonian Open Access. Needs an api.data.gov key. */

export function smithsonianCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  const content = obj(r.content);
  const dnr = obj(content.descriptiveNonRepeating);
  const media = arr(obj(dnr.online_media).media).map(obj).find((m) => /image/i.test(str(m.type)));
  if (!media) return null;
  const c = base(str(dnr.data_source) || 'Smithsonian', 'museum', `si:${str(r.id)}`);
  c.title = str(r.title) || str(obj(dnr.title).content);
  const free = obj(content.freetext);
  c.creator = str(obj(arr(free.name)[0]).content);
  c.date = str(obj(arr(free.date)[0]).content);
  c.originalUrl = str(media.content);
  c.thumbUrl = str(media.thumbnail) || c.originalUrl;
  c.sourcePage = str(dnr.record_link);
  return /cc0/i.test(str(obj(media.usage).access)) ? lic(c, 'CC0 1.0', 'cc0', 'https://creativecommons.org/publicdomain/zero/1.0/') : lic(c, 'Usage conditions apply', 'restricted');
}

export function smithsonianPager(get: Fetcher, text: string, key: string, seen: Set<string>): Pager {
  return new PagedSource('Smithsonian', 'museum', seen, async (page) => {
    const res = obj(obj(await get(`https://api.si.edu/openaccess/api/v1.0/search?${qs({ q: `${text} AND online_media_type:"Images"`, rows: PAGE, start: page * PAGE, api_key: key })}`)).response);
    return { items: arr(res.rows).map(smithsonianCandidate).filter(valid), more: (page + 1) * PAGE < num(res.rowCount) };
  });
}

/* Europeana. Needs a key. The rights field is a URL to the licence or rights statement. */

export function europeanaRights(url: string): { licence: string; cls: LicenceClass } {
  const u = url.toLowerCase();
  if (u.includes('publicdomain/zero')) return { licence: 'CC0 1.0', cls: 'cc0' };
  if (u.includes('publicdomain/mark') || u.includes('/noc-')) return { licence: 'Public domain', cls: 'pd' };
  const cc = u.match(/licenses\/([a-z-]+)\/([0-9.]+)/);
  if (cc) { const l = shortLicence(`CC ${cc[1].toUpperCase()} ${cc[2]}`); return { licence: l, cls: licenceClass(l) }; }
  if (u.includes('rightsstatements.org')) return { licence: 'In copyright', cls: 'restricted' };
  return { licence: 'unverified', cls: 'unknown' };
}

export function europeanaCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  const full = first(r.edmIsShownBy);
  const thumb = first(r.edmPreview);
  if (!full && !thumb) return null;
  const c = base(first(r.dataProvider) || 'Europeana', 'museum', `eu:${str(r.id)}`);
  c.title = first(r.title);
  c.creator = first(r.dcCreator);
  c.date = first(r.year);
  c.thumbUrl = thumb || full;
  c.originalUrl = full || thumb;
  c.sourcePage = str(r.guid);
  const rights = first(r.rights);
  const { licence, cls } = europeanaRights(rights);
  return lic(c, licence, cls, rights);
}

export function europeanaPager(get: Fetcher, text: string, key: string, seen: Set<string>): Pager {
  return new PagedSource('Europeana', 'museum', seen, async (page) => {
    const res = obj(await get(`https://api.europeana.eu/record/v2/search.json?${qs({ wskey: key, query: text, rows: PAGE, start: page * PAGE + 1, media: 'true', qf: 'TYPE:IMAGE' })}`));
    return { items: arr(res.items).map(europeanaCandidate).filter(valid), more: (page + 1) * PAGE < num(res.totalResults) };
  });
}

/* Harvard Art Museums. Needs a key. Images may be used for non-commercial purposes. */

export function harvardCandidate(rec: unknown): Candidate | null {
  const r = obj(rec);
  const url = str(r.primaryimageurl);
  if (!url || num(r.imagepermissionlevel) > 1) return null;
  const c = base('Harvard Art Museums', 'museum', `ham:${str(r.id)}`);
  c.title = str(r.title);
  c.creator = str(obj(arr(r.people)[0]).name);
  c.date = str(r.dated);
  c.thumbUrl = `${url}?width=480`;
  c.originalUrl = url;
  const img = obj(arr(r.images)[0]);
  c.width = num(img.width);
  c.height = num(img.height);
  c.sourcePage = str(r.url);
  return lic(c, 'Non-commercial use', 'nc');
}

export function harvardPager(get: Fetcher, text: string, key: string, seen: Set<string>): Pager {
  return new PagedSource('Harvard Art Museums', 'museum', seen, async (page) => {
    const res = obj(await get(`https://api.harvardartmuseums.org/object?${qs({ apikey: key, q: text, hasimage: 1, size: PAGE, page: page + 1 })}`));
    const info = obj(res.info);
    return { items: arr(res.records).map(harvardCandidate).filter(valid), more: num(info.page) < num(info.pages) };
  });
}

export interface SourceOptions { sources: Record<SourceId, boolean>; keys: Record<KeyedSource, string> }

/** Pagers for every source that is switched on (and has its key). asPerson searches the Rijksmuseum by maker rather than title. */
export function museumPagers(get: Fetcher, text: string, opts: SourceOptions, seen: Set<string>, asPerson: boolean): Pager[] {
  const on = (id: SourceId) => opts.sources[id] && (!SOURCE_INFO[id].key || !!opts.keys[id as KeyedSource]);
  const out: Pager[] = [];
  if (!text.trim()) return out;
  if (on('aic')) out.push(aicPager(get, text, seen));
  if (on('met')) out.push(metPager(get, text, seen));
  if (on('cleveland')) out.push(clevelandPager(get, text, seen));
  if (on('smk')) out.push(smkPager(get, text, seen));
  if (on('rijks')) out.push(rijksPager(get, text, seen, asPerson));
  if (on('loc')) out.push(locPager(get, text, seen));
  if (on('openverse')) out.push(openversePager(get, text, seen));
  if (on('smithsonian')) out.push(smithsonianPager(get, text, opts.keys.smithsonian, seen));
  if (on('europeana')) out.push(europeanaPager(get, text, opts.keys.europeana, seen));
  if (on('harvard')) out.push(harvardPager(get, text, opts.keys.harvard, seen));
  return out;
}

/** Words worth matching: lower case, accents kept, short words and quotes dropped. */
export function words(text: string): string[] {
  return text.toLowerCase().replace(/["“”'’()]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
}

/**
 * Museum and archive searches match any word, so "Bob Dylan" also finds Bob Thompson. Keep a result only if its
 * title, maker or description holds every word of a person's name, or most words of anything else.
 */
export function relevant(c: Candidate, query: string, person: boolean): boolean {
  const want = words(query);
  if (want.length === 0) return true;
  const have = new Set(words(`${c.title} ${c.creator} ${c.description}`));
  const hits = want.filter((w) => have.has(w)).length;
  return person ? hits === want.length : hits >= Math.ceil(want.length / 2);
}
