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

void test('find orders Wikidata, then Wikipedia, then search, and drops non-free local files', async () => {
  const calls: string[] = [];
  const get = async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    const p = u.searchParams;
    if (u.host === 'www.wikidata.org') return { claims: { P18: [{ mainsnak: { datavalue: { value: 'Wd.jpg' } } }] } };
    if (u.host.endsWith('wikipedia.org')) return { query: { pages: [{ title: 'Lion Man', pageimage: 'Fairuse.jpg', pageprops: { wikibase_item: 'Q7' } }] } };
    if (p.get('generator') === 'search') return { query: { pages: [page('File:S2.jpg', 'CC0', { index: 2 }), page('File:S1.jpg', 'Public domain', { index: 1 }), page('File:Wd.jpg', 'CC0')] } };
    const titles = p.get('titles') ?? '';
    if (titles === 'File:Wd.jpg') return { query: { pages: [page('File:Wd.jpg', 'CC BY 2.0')] } };
    if (titles === 'File:Fairuse.jpg') return { query: { pages: [{ title: 'File:Fairuse.jpg', missing: true }] } };
    return {};
  };
  const res = await findCandidates(get, { title: 'Lion Man', wikidata: '', wikipediaTitle: '', wikipediaLang: '', makers: [] }, { lang: 'en', limit: 10, search: true });
  assert.equal(res.wikidata, 'Q7', 'QID learned from the Wikipedia article');
  assert.deepEqual(res.candidates.map((c) => c.id), ['File:Wd.jpg', 'File:S1.jpg', 'File:S2.jpg']);
  assert.equal(res.candidates[0].matchedBy, 'wikidata');
  assert.ok(calls.every((u) => new URL(u).searchParams.get('format') === 'json'));
});

void test('a manual query skips matching and searches only', async () => {
  const hosts: string[] = [];
  const get = async (url: string) => { hosts.push(new URL(url).host); return { query: { pages: [] } }; };
  await findCandidates(get, { title: 'X', wikidata: 'Q1', wikipediaTitle: '', wikipediaLang: '', makers: [] }, { lang: 'en', limit: 5, search: false, query: 'bauhaus chair' });
  assert.deepEqual(hosts, ['commons.wikimedia.org']);
});
