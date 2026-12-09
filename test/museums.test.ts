import assert from 'node:assert/strict';
import test from 'node:test';
import { findAll } from '../src/providers/find.ts';
import {
  aicCandidate, relevant, clevelandCandidate, europeanaRights, harvardCandidate, locCandidate, metCandidate, openverseCandidate, smkCandidate, smithsonianCandidate, SOURCE_IDS,
} from '../src/providers/museums.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';

void test('museum records become candidates with the right licence', () => {
  const aic = aicCandidate({ id: 27992, title: 'A Sunday on La Grande Jatte', artist_title: 'Georges Seurat', date_display: '1884', image_id: 'abc', is_public_domain: true, thumbnail: { width: 3000, height: 2000 } }, 'https://www.artic.edu/iiif/2', 'museum');
  assert.equal(aic?.originalUrl, 'https://www.artic.edu/iiif/2/abc/full/1686,/0/default.jpg');
  assert.equal(aic?.thumbUrl, 'https://www.artic.edu/iiif/2/abc/full/843,/0/default.jpg');
  assert.equal(aic?.licenceClass, 'cc0');
  assert.equal(aic?.sourcePage, 'https://www.artic.edu/artworks/27992');
  assert.equal(aicCandidate({ id: 1, title: 'x' }, '', 'museum'), null, 'no image, no candidate');

  const met = metCandidate({ objectID: 436535, title: 'Wheat Field with Cypresses', artistDisplayName: 'Vincent van Gogh', objectDate: '1889', primaryImage: 'https://images.metmuseum.org/a.jpg', primaryImageSmall: 'https://images.metmuseum.org/s.jpg', isPublicDomain: true, objectURL: 'https://www.metmuseum.org/art/collection/search/436535' }, 'museum-id');
  assert.equal(met?.thumbUrl, 'https://images.metmuseum.org/s.jpg');
  assert.equal(met?.matchedBy, 'museum-id');
  assert.equal(met?.licence, 'CC0 1.0');

  const cma = clevelandCandidate({ id: 1, title: 'T', creators: [{ description: 'Anni Albers (American, 1899–1994)' }], creation_date: '1926', share_license_status: 'CC0', images: { web: { url: 'w.jpg', width: '893', height: '1000' }, print: { url: 'p.jpg', width: 3000, height: 3400 } }, url: 'https://clevelandart.org/art/1' });
  assert.equal(cma?.creator, 'Anni Albers');
  assert.equal(cma?.originalUrl, 'p.jpg');
  assert.equal(cma?.width, 3000);

  const smk = smkCandidate({ object_number: 'KMS1', titles: [{ title: 'Portrait' }], production: [{ creator: 'Hammershøi' }], image_thumbnail: 't.jpg', image_iiif_id: 'https://iip.smk.dk/iiif/jp2/x', public_domain: true });
  assert.equal(smk?.originalUrl, 'https://iip.smk.dk/iiif/jp2/x/full/!2048,2048/0/default.jpg');
  assert.equal(smk?.licenceClass, 'pd');

  const loc = locCandidate({ id: 'http://www.loc.gov/item/1/', title: 'Bob Dylan', image_url: ['https://tile.loc.gov/a.gif#h=100&w=80', 'https://tile.loc.gov/b.jpg#h=600&w=480', 'https://tile.loc.gov/c.jpg#h=3000&w=2400'], url: 'https://www.loc.gov/item/1/' });
  assert.equal(loc?.thumbUrl, 'https://tile.loc.gov/b.jpg');
  assert.equal(loc?.originalUrl, 'https://tile.loc.gov/c.jpg');
  assert.equal(loc?.width, 2400);
  assert.equal(loc?.licenceClass, 'unknown');
  assert.equal(locCandidate({ access_restricted: true, image_url: ['a.jpg'] }), null);

  const ov = openverseCandidate({ id: 'u1', title: 'Dylan live', creator: 'jim', license: 'by-sa', license_version: '2.0', url: 'https://live.staticflickr.com/x.jpg', thumbnail: 'https://api.openverse.org/t', foreign_landing_url: 'https://flickr.com/p', width: 1600, height: 1200, source: 'flickr' });
  assert.equal(ov?.licence, 'CC BY-SA 2.0');
  assert.equal(ov?.licenceClass, 'by-sa');
  assert.equal(ov?.provider, 'Openverse, flickr');
  assert.equal(openverseCandidate({ id: 'u2', url: 'x', license: 'by-nc' })?.licenceClass, 'nc');

  const si = smithsonianCandidate({ id: 's1', title: 'T', content: { descriptiveNonRepeating: { data_source: 'National Portrait Gallery', record_link: 'r', online_media: { media: [{ type: 'Images', content: 'big.jpg', thumbnail: 'th.jpg', usage: { access: 'CC0' } }] } } } });
  assert.equal(si?.provider, 'National Portrait Gallery');
  assert.equal(si?.licenceClass, 'cc0');

  assert.deepEqual(europeanaRights('http://creativecommons.org/publicdomain/mark/1.0/'), { licence: 'Public domain', cls: 'pd' });
  assert.equal(europeanaRights('http://creativecommons.org/licenses/by-sa/4.0/').licence, 'CC BY-SA 4.0');
  assert.equal(europeanaRights('http://rightsstatements.org/vocab/InC/1.0/').cls, 'restricted');

  const ham = harvardCandidate({ id: 9, title: 'T', primaryimageurl: 'https://nrs.harvard.edu/urn-3:HUAM:1', imagepermissionlevel: 0 });
  assert.equal(ham?.licenceClass, 'nc');
  assert.equal(harvardCandidate({ id: 9, primaryimageurl: 'x', imagepermissionlevel: 2 }), null);
});

void test('keyless sources are on by default; keyed ones wait for a key', () => {
  for (const id of SOURCE_IDS) assert.equal(DEFAULT_SETTINGS.sources[id], !['smithsonian', 'europeana', 'harvard'].includes(id), id);
});

void test('findAll adds a work\'s own museum record from its Wikidata ID and learns the kind', async () => {
  const urls: string[] = [];
  const get = async (url: string) => {
    urls.push(url);
    const u = new URL(url);
    if (u.host === 'www.wikidata.org') return { claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q3305213' } } } }], P170: [{}], P3634: [{ mainsnak: { datavalue: { value: '436535' } } }] } };
    if (u.pathname.endsWith('/objects/436535')) return { objectID: 436535, title: 'Wheat Field', primaryImage: 'f.jpg', primaryImageSmall: 's.jpg', isPublicDomain: true };
    if (u.host === 'api.artic.edu') return { data: [{ id: 5, title: 'Wheat Field, study', image_id: 'z', is_public_domain: true }], pagination: { current_page: 1, total_pages: 3 } };
    return {};
  };
  const sources = Object.fromEntries(SOURCE_IDS.map((id) => [id, id === 'aic'])) as typeof DEFAULT_SETTINGS.sources;
  const res = await findAll(get, { title: 'Wheat Field', wikidata: 'Q1', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' }, { lang: 'en', limit: 5, search: 'never', museums: true, sources, keys: DEFAULT_SETTINGS.keys });
  assert.equal(res.kind, 'work');
  assert.deepEqual(res.candidates.map((c) => `${c.matchedBy}:${c.id}`), ['museum-id:met:436535', 'museum:aic:5']);
  assert.equal(res.more.length, 1, 'the Art Institute has more pages');

  const person = await findAll(async (url) => (new URL(url).host === 'www.wikidata.org' ? { claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q5' } } } }] } } : {}),
    { title: 'Bob Dylan', wikidata: 'Q392', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' }, { lang: 'en', limit: 5, search: 'never', museums: false, sources, keys: DEFAULT_SETTINGS.keys });
  assert.equal(person.kind, 'person');
});

void test('museum results must match the name: Bob Dylan does not bring Bob Thompson', () => {
  const base = metCandidate({ objectID: 1, title: 'Death of the Infant Bethel', artistDisplayName: 'Bob Thompson', primaryImage: 'x.jpg', isPublicDomain: false }, 'museum');
  assert.ok(base);
  assert.equal(relevant(base, 'Bob Dylan', true), false);
  assert.equal(relevant({ ...base, title: 'Bob Dylan at Newport', creator: 'Rowland Scherman' }, 'Bob Dylan', true), true);
  assert.equal(relevant({ ...base, title: 'A Sunday on La Grande Jatte' }, 'Sunday Grande Jatte Seurat', false), true);
});
