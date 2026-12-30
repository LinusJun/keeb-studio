import test from 'node:test';
import assert from 'node:assert/strict';
import definitionJson from '../src/keyboards/lism/keyboard.json' with {type: 'json'};
import demo from '../src/keyboards/lism/demo.json' with {type: 'json'};
import {mockSession} from '../src/lib/mock-session.ts';
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {settingsClient} from '@4mplelab/keebline-zmk/settings';

const definition = {...definitionJson, demo} as KeyboardDefinition;
const defaults = {numerator: 1, denominator: 1, scroll: 16, snap: true};
const changed = {numerator: 3, denominator: 2, scroll: 10, snap: false};
const request = (s: ReturnType<typeof mockSession>, keymap: object) => s.rpc({keymap} as never) as Promise<any>;

test('demo pointer-only changes participate in top-level save and discard', async () => {
  const s = mockSession(definition), p = s.lismPointer!;
  assert.equal(p.demo, true);
  assert.deepEqual(await p.pointer(), defaults);
  assert.equal((await request(s, {checkUnsavedChanges: true})).keymap.checkUnsavedChanges, false);
  await p.setPointer(changed);
  assert.equal((await request(s, {checkUnsavedChanges: true})).keymap.checkUnsavedChanges, true);
  await request(s, {saveChanges: true});
  assert.equal((await request(s, {checkUnsavedChanges: true})).keymap.checkUnsavedChanges, false);
  await p.setPointer({...changed, numerator: 5});
  await request(s, {discardChanges: true});
  assert.deepEqual(await p.pointer(), changed);
  assert.equal((await request(s, {checkUnsavedChanges: true})).keymap.checkUnsavedChanges, false);
});

test('demo pointer shares save/discard with key edits and survives keymap reloads', async () => {
  const s = mockSession(definition), p = s.lismPointer!;
  const before = (await request(s, {getKeymap: true})).keymap.getKeymap.layers;
  const binding = before[0].bindings[0];
  await request(s, {setLayerBinding: {layerId: 0, keyPosition: 1, binding}});
  await p.setPointer(changed);
  const edited = (await request(s, {getKeymap: true})).keymap.getKeymap.layers;
  assert.deepEqual(edited[0].bindings[1], binding);
  assert.deepEqual(await p.pointer(), changed);
  await request(s, {saveChanges: true});
  await request(s, {setLayerBinding: {layerId: 0, keyPosition: 1, binding: before[0].bindings[1]}});
  await p.setPointer(defaults);
  await request(s, {discardChanges: true});
  assert.deepEqual((await request(s, {getKeymap: true})).keymap.getKeymap.layers, edited);
  assert.deepEqual(await p.pointer(), changed);
});

test('demo pointer state is isolated per session and cannot be mutated by readers', async () => {
  const a = mockSession(definition), b = mockSession(definition);
  await a.lismPointer!.setPointer(changed);
  await request(a, {saveChanges: true});
  const read = await a.lismPointer!.pointer(); read.numerator = 99;
  assert.deepEqual(await a.lismPointer!.pointer(), changed);
  assert.deepEqual(await b.lismPointer!.pointer(), defaults);
  await a.close();
  assert.deepEqual(await mockSession(definition).lismPointer!.pointer(), defaults);
});

test('demo rejects invalid settings without changing live or saved values', async () => {
  const s = mockSession(definition), p = s.lismPointer!;
  for (const field of ['numerator', 'denominator', 'scroll']) {
    for (const invalid of [0, -1, 1.2, 1001, NaN, Infinity]) {
      await assert.rejects(p.setPointer({...defaults, [field]: invalid}), /整数/);
    }
  }
  await assert.rejects(p.setPointer({...defaults, snap: 1 as never}), /Snap/);
  assert.deepEqual(await p.pointer(), defaults);
  assert.equal((await request(s, {checkUnsavedChanges: true})).keymap.checkUnsavedChanges, false);
});

test('LisM demo offers only implemented pointer options; other keyboards keep generic RIP', () => {
  const lism = mockSession(definition);
  assert.equal(settingsClient(lism, 'pointer'), null);
  const other = mockSession({...definition, id: 'generic-test', logicalKeyCount: undefined, demo: undefined});
  assert.equal(other.lismPointer, undefined);
  assert.ok(settingsClient(other, 'pointer'));
});
