import assert from 'node:assert/strict';
import test from 'node:test';
import { profileFromItem, profileFromNote, ROUTES } from '../src/profile.ts';
import { findAll } from '../src/providers/find.ts';
import { SOURCE_IDS } from '../src/providers/museums.ts';
import { NO_ITEM } from '../src/providers/wikimedia.ts';
import { DEFAULT_SETTINGS } from '../src/settings.ts';

void test('the note says what it is about', () => {
  assert.equal(profileFromNote({ type: 'person', disciplines: ['Music', 'Literature'] }), 'person');
  assert.equal(profileFromNote({ type: 'person', disciplines: ['Textiles', 'Visual art'] }), 'artist');
  assert.equal(profileFromNote({ type: 'artwork' }), 'artwork');
  assert.equal(profileFromNote({ type: 'film' }), 'media');
  assert.equal(profileFromNote({ type: 'event' }), 'history');
  assert.equal(profileFromNote({ type: 'civilization' }), 'history');
  assert.equal(profileFromNote({ type: 'place' }), 'place');
  assert.equal(profileFromNote({}), '');
});

void test('so does Wikidata', () => {
  assert.equal(profileFromItem({ ...NO_ITEM, human: true, types: ['Q5'], occupations: ['Q177220'] }), 'person');
  assert.equal(profileFromItem({ ...NO_ITEM, human: true, types: ['Q5'], occupations: ['Q1028181'] }), 'artist');
  assert.equal(profileFromItem({ ...NO_ITEM, types: ['Q3305213'] }), 'artwork');
  assert.equal(profileFromItem({ ...NO_ITEM, types: ['Q198'] }), 'history');
  assert.equal(profileFromItem({ ...NO_ITEM, located: true }), 'place');
});

void test('Dylan is not searched in art museums; a typed search asks every source', async () => {
  const hosts = new Set<string>();
  const get = async (url: string) => { hosts.add(new URL(url).host); return {}; };
  const all = Object.fromEntries(SOURCE_IDS.map((id) => [id, true])) as typeof DEFAULT_SETTINGS.sources;
  const opts = { lang: 'en', limit: 5, search: 'never' as const, museums: true, sources: all, keys: { smithsonian: 'k', europeana: 'k', harvard: 'k' } };
  const dylan = { title: 'Bob Dylan', wikidata: '', wikipediaTitle: '', wikipediaLang: '', makers: [], kind: 'person' as const, hint: 'person' as const };
  const res = await findAll(get, dylan, opts);
  assert.equal(res.profile, 'person');
  assert.ok(hosts.has('www.loc.gov') && hosts.has('api.openverse.org'));
  assert.ok(!hosts.has('api.artic.edu') && !hosts.has('collectionapi.metmuseum.org'), [...hosts].join(' '));
  hosts.clear();
  await findAll(get, dylan, { ...opts, query: 'Bob Dylan portrait' });
  assert.ok(hosts.has('api.artic.edu'));
  assert.deepEqual(ROUTES.person.includes('aic'), false);
});
