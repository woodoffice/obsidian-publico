import assert from 'node:assert/strict';
import test from 'node:test';
import { candidateFromCommons, fileTitle, findCandidates, plainText } from '../src/providers/wikimedia.ts';

const page = (title: string, licence: string, extra: Record<string, unknown> = {}) => ({
  title, index: 1,
  imageinfo: [{
    url: `https://upload.wikimedia.org/${title}`, thumburl: 'https://upload.wikimedia.org/thumb', descriptionurl: `https://commons.wikimedia.org/wiki/${title}`,
    width: 2000, height: 1500, size: 900000, mime: 'image/jpeg',
    extmetadata: {
      LicenseShortName: { value: licence }, Artist: { value: '<a href="//x">Thilo Parg</a>' }, Credit: { value: 'Own work' },
      DateTimeOriginal: { value: '2013' }, AttributionRequired: { value: 'true' }, ObjectName: { value: 'Löwenmensch' },
    },
  }],
  ...extra,
});

void test('Commons pages become documented candidates', () => {
  const c = candidateFromCommons(page('File:Loewenmensch2.jpg', 'CC BY-SA 4.0'), 'wikidata', 'Q1')!;
  assert.equal(c.creator, 'Thilo Parg');
  assert.equal(c.institution, '', 'own work is not an institution');
  assert.equal(c.licence, 'CC BY-SA 4.0');
  assert.equal(c.licenceClass, 'by-sa');
  assert.equal(c.title, 'Löwenmensch');
  assert.equal(c.sourcePage, 'https://commons.wikimedia.org/wiki/File:Loewenmensch2.jpg');
  assert.equal(candidateFromCommons({ title: 'File:Gone.jpg', missing: true }, 'search'), null);
  assert.equal(candidateFromCommons(page('File:a.pdf', 'CC0', { imageinfo: [{ url: 'u', mime: 'application/pdf' }] }), 'search'), null);
});

void test('helpers clean HTML and file names', () => {
  assert.equal(plainText('<b>A</b> &amp; B&#39;s<br/>C'), "A & B's C");
  assert.equal(fileTitle('https://commons.wikimedia.org/wiki/File:Lion_Man.jpg'), 'File:Lion Man.jpg');
  assert.equal(fileTitle('Lion Man.jpg'), 'File:Lion Man.jpg');
});

void test('find orders Wikidata, Wikipedia, depicts, category, creator, then search, and notes a non-free lead image', async () => {
  const get = async (url: string) => {
    const u = new URL(url);
    const p = u.searchParams;
    if (u.host === 'www.wikidata.org') return { claims: { P18: [{ mainsnak: { datavalue: { value: 'Wd.jpg' } } }], P373: [{ mainsnak: { datavalue: { value: 'Anni Albers' } } }] } };
    if (u.host.endsWith('wikipedia.org') && p.get('prop')?.startsWith('imageinfo')) return { query: { pages: [page('File:Fairuse.jpg', 'Fair use')] } };
    if (u.host.endsWith('wikipedia.org')) return { query: { pages: [{ title: 'Anni Albers', pageimage: 'Fairuse.jpg', pageprops: { wikibase_item: 'Q7' } }] } };
    const search = p.get('gsrsearch') ?? '';
    if (search.startsWith('haswbstatement:P180=Q7')) return { query: { pages: [page('File:Portrait.jpg', 'CC BY 2.0')] } };
    if (search.startsWith('haswbstatement:P170=Q7')) return { query: { pages: [page('File:Weaving.jpg', 'Public domain'), page('File:Wd.jpg', 'CC0')] } };
    if (p.get('gcmtitle') === 'Category:Anni Albers') return { query: { pages: [page('File:Cat.jpg', 'CC0')] } };
    if (p.get('generator') === 'search') return { query: { pages: [page('File:S2.jpg', 'CC0', { index: 2 }), page('File:S1.jpg', 'Public domain', { index: 1 })] } };
    const titles = p.get('titles') ?? '';
    if (titles === 'File:Wd.jpg') return { query: { pages: [page('File:Wd.jpg', 'CC BY 2.0')] } };
    if (titles === 'File:Fairuse.jpg') return { query: { pages: [{ title: 'File:Fairuse.jpg', missing: true }] } };
    return {};
  };
  const res = await findCandidates(get, { title: 'Anni Albers', wikidata: '', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' as const }, { lang: 'en', limit: 10, search: 'always' });
  assert.equal(res.wikidata, 'Q7', 'QID learned from the Wikipedia article');
  assert.deepEqual(res.candidates.map((c) => c.id), ['File:Wd.jpg', 'File:Fairuse.jpg', 'File:Portrait.jpg', 'File:Cat.jpg', 'File:Weaving.jpg', 'File:S1.jpg', 'File:S2.jpg']);
  assert.deepEqual(res.candidates.map((c) => c.matchedBy), ['wikidata', 'wikipedia', 'depicts', 'category', 'creator', 'search', 'search']);
  const fair = res.candidates[1];
  assert.equal(fair.licence, 'Non-free');
  assert.equal(fair.licenceClass, 'restricted');
  assert.equal(res.notes.length, 1);
  assert.deepEqual(res.more.map((m) => m.matchedBy), [], 'single pages with no continue token are finished');

  const quick = await findCandidates(get, { title: 'Anni Albers', wikidata: 'Q7', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' as const }, { lang: 'en', limit: 10, search: 'never', deep: false });
  assert.deepEqual(quick.candidates.map((c) => c.id), ['File:Wd.jpg', 'File:Fairuse.jpg'], 'quick grab uses only the direct matches; the licence filter decides later');
});

void test('a typed query still shows the note matches first, then searches for the query', async () => {
  const searches: string[] = [];
  const get = async (url: string) => {
    const p = new URL(url).searchParams;
    if (p.get('generator') === 'search') searches.push(p.get('gsrsearch') ?? '');
    return { query: { pages: [] } };
  };
  await findCandidates(get, { title: 'X', wikidata: 'Q1', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' as const }, { lang: 'en', limit: 5, search: 'auto', query: 'bauhaus chair' });
  assert.deepEqual(searches, ['haswbstatement:P180=Q1 filetype:bitmap|drawing', 'haswbstatement:P170=Q1 filetype:bitmap|drawing', 'bauhaus chair filetype:bitmap|drawing']);
});

void test('auto search skips the name search when the note already matched, and asks Wikipedia for any lead image', async () => {
  const urls: URL[] = [];
  const get = async (url: string) => {
    const u = new URL(url); urls.push(u);
    const p = u.searchParams;
    if (u.host === 'www.wikidata.org') return { claims: {} };
    if (u.host.endsWith('wikipedia.org')) return { query: { pages: [{ title: 'X', pageimage: 'Lead.jpg' }] } };
    if (p.get('gsrsearch')?.startsWith('haswbstatement:P170')) return { query: { pages: [page('File:A.jpg', 'CC0'), page('File:B.jpg', 'CC0'), page('File:C.jpg', 'CC0')] } };
    return { query: { pages: [] } };
  };
  const res = await findCandidates(get, { title: 'Anni Albers', wikidata: 'Q7', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' as const }, { lang: 'en', limit: 5, search: 'auto', query: 'anni albers' });
  assert.equal(res.searched, false, 'typing the title is not a new query, and three matches are enough');
  assert.ok(urls.some((u) => u.host === 'en.wikipedia.org' && u.searchParams.get('pilicense') === 'any'));
});

void test('credits are cleaned of footnote marks, links and clock times', async () => {
  const { cleanDate } = await import('../src/providers/wikimedia.ts');
  assert.equal(plainText('Anni Albers, [1]'), 'Anni Albers');
  assert.equal(plainText('J R, https://www.flickr.com/photos/1/2/'), 'J R');
  assert.equal(cleanDate('2008-01-02 16:24:49'), '2008-01-02');
  assert.equal(cleanDate('about 1900'), 'about 1900');
});

void test('a pager reads the next page with the continue token and never repeats an image', async () => {
  const offsets: string[] = [];
  const get = async (url: string) => {
    const p = new URL(url).searchParams;
    if (p.get('generator') !== 'search') return {};
    const off = p.get('gsroffset') ?? '0';
    offsets.push(off);
    if (off === '0') return { continue: { gsroffset: '2', continue: 'gsroffset||' }, query: { pages: [page('File:A.jpg', 'CC0', { index: 1 }), page('File:B.jpg', 'CC0', { index: 2 })] } };
    return { query: { pages: [page('File:B.jpg', 'CC0', { index: 3 }), page('File:C.jpg', 'CC0', { index: 4 })] } };
  };
  const res = await findCandidates(get, { title: 'X', wikidata: '', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'other' as const }, { lang: 'en', limit: 2, search: 'always', deep: false });
  assert.deepEqual(res.candidates.map((c) => c.id), ['File:A.jpg', 'File:B.jpg']);
  assert.equal(res.more.length, 1);
  const next = await res.more[0].next();
  assert.deepEqual(next.map((c) => c.id), ['File:C.jpg']);
  assert.ok(res.more[0].done);
  assert.deepEqual(offsets, ['0', '2']);
});
