import assert from 'node:assert/strict';
import test from 'node:test';
import { junkReason, kindFromType, rank } from '../src/rank.ts';
import type { Candidate } from '../src/types.ts';

const base: Candidate = {
  provider: 'commons', matchedBy: 'category', id: 'File:x.jpg', title: 'x', thumbUrl: '', originalUrl: '', width: 2000, height: 1500,
  mime: 'image/jpeg', bytes: 0, creator: '', date: '', licence: 'CC0 1.0', licenceClass: 'cc0', licenceUrl: '', attributionRequired: false,
  sourcePage: '', institution: '', credit: '', artworkRights: '', description: '', wikidata: '',
};
const c = (o: Partial<Candidate>): Candidate => ({ ...base, ...o });

void test('junk is left out: screenshots, logos, flags, tiny and odd shapes', () => {
  assert.ok(junkReason(c({ id: 'File:Screenshot 2023.png' })));
  assert.ok(junkReason(c({ title: 'Bauhaus logo' })));
  assert.ok(junkReason(c({ width: 200, height: 150 })));
  assert.ok(junkReason(c({ width: 4000, height: 800 })));
  assert.equal(junkReason(c({ title: 'Anni Albers, Tapestry, 1948' })), null);
  // A small non-free Wikipedia portrait is still the note's own image.
  assert.equal(junkReason(c({ matchedBy: 'wikipedia', width: 220, height: 300 })), null);
});

void test('for a person the portrait leads; for a work the Wikidata image leads', () => {
  const list = [
    c({ id: 'a', matchedBy: 'wikidata', title: 'Tapestry' }),
    c({ id: 'b', matchedBy: 'wikipedia', title: 'Anni Albers' }),
    c({ id: 'c', matchedBy: 'category', mime: 'image/png', title: 'June12 page' }),
    c({ id: 'd', matchedBy: 'creator', title: 'Design for a rug' }),
  ];
  assert.deepEqual(rank(list, 'person').kept.map((x) => x.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(rank(list, 'work').kept.map((x) => x.id), ['a', 'b', 'c', 'd']);
});

void test('note types map to subject kinds', () => {
  assert.equal(kindFromType('person'), 'person');
  assert.equal(kindFromType('building'), 'work');
  assert.equal(kindFromType('painting'), 'work');
  assert.equal(kindFromType('place'), 'place');
  assert.equal(kindFromType(undefined), 'other');
});

void test('for a person, things named after them sink below photos of them', () => {
  const list = [
    c({ id: 'label', matchedBy: 'depicts', title: 'Like a Rolling Stone 45 rpm label' }),
    c({ id: 'drive', matchedBy: 'depicts', title: 'Bob Dylan Drive sign' }),
    c({ id: 'concert', matchedBy: 'search', title: 'Bob Dylan performing in 1984' }),
    c({ id: 'photo', matchedBy: 'depicts', title: 'Bob Dylan and Joan Baez' }),
    c({ id: 'single', matchedBy: 'depicts', title: 'Bob Dylan Knockin on Heavens Door', tags: 'Bob Dylan singles · Knockin\' on Heaven\'s Door' }),
  ];
  assert.deepEqual(rank(list, 'person').kept.map((x) => x.id), ['photo', 'concert', 'label', 'drive', 'single']);
});

void test('for a place, its map and category beat photos merely taken there', () => {
  const list = [
    c({ id: 'butterfly', matchedBy: 'depicts', title: 'Skipper butterfly' }),
    c({ id: 'map', matchedBy: 'wikidata', title: 'USA orthographic map', mime: 'image/png' }),
    c({ id: 'skyline', matchedBy: 'category', title: 'Lower Manhattan' }),
  ];
  assert.deepEqual(rank(list, 'place').kept.map((x) => x.id), ['map', 'skyline', 'butterfly']);
  assert.equal(kindFromType('place'), 'place');
});
