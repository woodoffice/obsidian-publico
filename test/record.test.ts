import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChanges, isEmpty, placeSpecimen, planChanges, proposedValues, restore, specimenBlock } from '../src/record.ts';
import { PRESETS } from '../src/settings.ts';
import type { Candidate } from '../src/types.ts';

const c: Candidate = {
  provider: 'commons', matchedBy: 'wikidata', id: 'File:Haus am Horn.jpg', title: 'Haus am Horn exterior',
  thumbUrl: 't', originalUrl: 'https://upload.wikimedia.org/x.jpg', width: 4000, height: 3000, mime: 'image/jpeg', bytes: 1,
  creator: 'JensKunstfreund', date: '2024-06-24', licence: 'CC BY-SA 4.0', licenceClass: 'by-sa', licenceUrl: '',
  attributionRequired: true, sourcePage: 'https://commons.wikimedia.org/wiki/File:Haus_am_Horn.jpg', institution: '',
  credit: '', artworkRights: '', description: '', wikidata: 'Q1',
};
const atlas = PRESETS.atlas;
const values = proposedValues(c, '90 Assets/haus-am-horn-abc.jpg', 'not-cleared');

void test('empty fields are filled, filled fields are kept', () => {
  const changes = planChanges({ 'image license': 'unverified', wikidata: 'Q1', makers: ['[[Georg Muche]]'] }, atlas, values);
  const by = Object.fromEntries(changes.map((ch) => [ch.property, ch.action]));
  assert.equal(by.cover, 'add');
  assert.equal(by['image status'], 'add');
  assert.equal(by['image license'], 'keep');
  assert.equal(by['commercial use'], 'add');
  assert.equal(by.wikidata, undefined, 'identical value produces no change');
  assert.equal(by['artwork rights'], undefined, 'nothing proposed, nothing written');
});

void test('commercial use is never replaced on its own', () => {
  const changes = planChanges({ 'commercial use': 'permitted' }, atlas, values, new Set(['commercialUse']));
  assert.equal(changes.find((ch) => ch.role === 'commercialUse')?.action, 'keep');
});

void test('a new cover carries every image field with it and resets clearance', () => {
  const fm = { cover: '[[old.jpg]]', 'image license': 'CC0 1.0', credit: 'Old', 'commercial use': 'permitted', 'artwork rights': 'Public domain', wikidata: 'Q9' };
  const changes = planChanges(fm, atlas, values, new Set(['cover']));
  const by = Object.fromEntries(changes.map((ch) => [ch.property, ch.action]));
  assert.equal(by.cover, 'replace');
  assert.equal(by['image license'], 'replace');
  assert.equal(by.credit, 'replace');
  assert.equal(by['commercial use'], 'replace');
  assert.equal(by.wikidata, 'keep', 'identity is not an image field');
});

void test('disabled roles are never written', () => {
  const changes = planChanges({}, PRESETS.generic, values);
  assert.deepEqual(changes.map((ch) => ch.property).sort(), ['cover', 'credit', 'image license', 'image source']);
});

void test('apply and restore round-trip, including fields that did not exist', () => {
  const fm: Record<string, unknown> = { title: 'x', credit: '' };
  const prev = applyChanges(fm, planChanges(fm, atlas, values));
  assert.equal(fm.cover, '[[90 Assets/haus-am-horn-abc.jpg]]');
  assert.equal(fm['commercial use'], 'not-cleared');
  restore(fm, prev);
  assert.deepEqual(fm, { title: 'x', credit: '' });
});

void test('empty means missing, blank or an empty list', () => {
  assert.ok(isEmpty(undefined) && isEmpty(null) && isEmpty(' ') && isEmpty([]) && isEmpty(['']));
  assert.ok(!isEmpty('x') && !isEmpty(0) && !isEmpty(['a']));
});

void test('credit is assembled from the source record and the specimen block follows Atlas', () => {
  assert.equal(values.credit, 'JensKunstfreund, Haus am Horn exterior, 2024-06-24');
  const block = specimenBlock('90 Assets/a.jpg', c, 'not cleared');
  assert.match(block, /^!\[\[90 Assets\/a\.jpg\]\]\n\n\^specimen\n/);
  assert.match(block, /\*\*Image licence:\*\* CC BY-SA 4\.0/);
});

void test('specimen goes under the properties, like Atlas people notes', () => {
  const note = '---\ntype: person\n---\n## Bio\nText.\n';
  const out = placeSpecimen(note, '90 Assets/new.jpg', '', c, { position: 'top', caption: false, notCleared: 'not-cleared' });
  assert.equal(out, '---\ntype: person\n---\n\n![[90 Assets/new.jpg]]\n\n^specimen\n\n## Bio\nText.\n');
  const end = placeSpecimen(note, '90 Assets/new.jpg', '', c, { position: 'end', caption: true, notCleared: 'not cleared' });
  assert.match(end, /Text\.\n\n!\[\[90 Assets\/new\.jpg\]\]\n\n\^specimen\n\n\*JensKunstfreund/);
});

void test('the top specimen follows the cover; a specimen further down is repointed only if it shows the old cover', () => {
  const note = '---\ncover: "[[90 Assets/old.jpg]]"\n---\n\n![[90 Assets/old.jpg]]\n\n^specimen\n\n## Bio\n';
  const out = placeSpecimen(note, '90 Assets/new.jpg', '[[90 Assets/old.jpg]]', c, { position: 'top', caption: false, notCleared: 'x' });
  assert.equal(out, note.replace('![[90 Assets/old.jpg]]', '![[90 Assets/new.jpg]]'));
  const top = placeSpecimen(note, '90 Assets/new.jpg', '[[90 Assets/different.jpg]]', c, { position: 'top', caption: false, notCleared: 'x' });
  assert.equal(top, note.replace('![[90 Assets/old.jpg]]', '![[90 Assets/new.jpg]]'));
  const lower = '---\ncover: x\n---\n\n## Bio\n\n![[90 Assets/plate.jpg]]\n\n^specimen\n';
  assert.equal(placeSpecimen(lower, '90 Assets/new.jpg', '[[90 Assets/different.jpg]]', c, { position: 'top', caption: false, notCleared: 'x' }), lower);
  const noFm = placeSpecimen('Just text', 'a.jpg', '', c, { position: 'top', caption: false, notCleared: 'x' });
  assert.equal(noFm, '\n![[a.jpg]]\n\n^specimen\n\nJust text');
});
