import assert from 'node:assert/strict';
import test from 'node:test';
import { admits, licenceClass, shortLicence } from '../src/licence.ts';
import { assetName, extensionFor, slugify } from '../src/naming.ts';
import { linkText, parseQid, parseWikipediaUrl, subjectFrom } from '../src/subject.ts';
import { normalizeSettings, PRESETS } from '../src/settings.ts';

void test('licences normalise to short forms and classes', () => {
  const cases: [string, string, string][] = [
    ['CC BY-SA 4.0', 'CC BY-SA 4.0', 'by-sa'],
    ['cc-by-sa-3.0', 'CC BY-SA 3.0', 'by-sa'],
    ['CC BY 2.0', 'CC BY 2.0', 'by'],
    ['CC0', 'CC0 1.0', 'cc0'],
    ['Public domain', 'Public domain', 'pd'],
    ['PD-old-100', 'Public domain', 'pd'],
    ['CC BY-NC-SA 4.0', 'CC BY-NC-SA 4.0', 'nc'],
    ['CC BY-ND 2.0', 'CC BY-ND 2.0', 'nd'],
    ['Fair use', 'Non-free', 'restricted'],
    ['Some odd terms', 'Some odd terms', 'other'],
    ['', 'unverified', 'unknown'],
  ];
  for (const [raw, short, cls] of cases) {
    assert.equal(shortLicence(raw), short, raw);
    assert.equal(licenceClass(raw), cls, raw);
  }
});

void test('asset names follow slug-hash.ext', () => {
  assert.equal(slugify('Außenaufnahmen Haus am Horn in Weimar 01'), 'aussenaufnahmen-haus-am-horn-in-weimar-01');
  assert.equal(slugify('Hon’ami Kōetsu'), 'honami-koetsu');
  assert.equal(slugify('!!!'), 'image');
  assert.equal(assetName('Lion Man', '8415c826046c', 'jpg'), 'lion-man-8415c826046c.jpg');
  assert.equal(extensionFor('image/jpeg', 'x.JPEG'), 'jpg');
  assert.equal(extensionFor('', 'https://x/y/Loewenmensch2.TIF?a=1'), 'tif');
});

void test('subject reads Wikidata, Wikipedia URL and makers from the note', () => {
  const s = subjectFrom('Haus am Horn', { wikidata: 'Q123', url: 'https://de.wikipedia.org/wiki/Haus_am_Horn', makers: ['[[People/Georg Muche|Muche]]'] }, 'wikidata');
  assert.deepEqual(s, { title: 'Haus am Horn', wikidata: 'Q123', wikipediaTitle: 'Haus am Horn', wikipediaLang: 'de', makers: ['Georg Muche'], kind: 'other', hint: '' });
  assert.equal(parseQid('https://www.wikidata.org/wiki/Q42'), 'Q42');
  assert.equal(parseWikipediaUrl('https://example.com/wiki/X'), null);
  assert.equal(linkText('plain'), 'plain');
});

void test('settings recover from bad data and the Atlas preset maps Atlas properties', () => {
  const s = normalizeSettings({ preset: 'atlas', minWidth: -5, language: 'EN!!', licences: ['cc0', 'bogus'], mapping: { cover: { property: '', enabled: 'yes' } } });
  assert.equal(s.assetFolder, '90 Assets');
  assert.equal(s.minWidth, 0);
  assert.equal(s.language, 'en');
  assert.deepEqual(s.licences, ['cc0']);
  assert.deepEqual(s.mapping.cover, PRESETS.atlas.cover);
  assert.equal(s.mapping.imageLicense.property, 'image license');
  assert.equal(normalizeSettings(undefined).preset, 'generic');
  assert.ok(!normalizeSettings(undefined).licences.includes('nc'), 'open licences only by default');
  assert.ok(normalizeSettings({ preset: 'atlas' }).licences.includes('nc'), 'Atlas preset adds non-commercial and non-free');
});

void test('non-commercial admits restricted images, open filters do not', () => {
  assert.ok(!admits(['pd', 'cc0', 'by', 'by-sa'], 'restricted'));
  assert.ok(admits(['pd', 'nc'], 'restricted'));
  assert.ok(admits(['nc'], 'unknown'));
  assert.ok(!admits(['nc'], 'nd'));
});
