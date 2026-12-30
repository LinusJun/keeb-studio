import {test} from 'node:test';
import assert from 'node:assert/strict';
import definitionJson from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import inventory from '../docs/lism-integration/firmware-inventory.json' with {type:'json'};
import {demoKeymap, mockSession} from '../src/lib/mock-session.ts';
import {mockSettings} from '../src/lib/mock-settings.ts';
import {socketView} from '../src/lib/modules-view.ts';
import {moduleWrites} from '../src/lib/module-writes.ts';
import type {KeyboardDefinition} from '../src/lib/definitions.ts';

const definition = {...definitionJson,demo} as KeyboardDefinition;
const made = demoKeymap(definition,58);

test('Game keeps G as Z, adds Z directly left of the stick, keeps F and stick up 3', () => {
  for (const [p,code] of [[14,0x7001d],[32,0x7001d],[35,0x70009],[42,0x70020]]) {
    assert.deepEqual(made.layers[1].bindings[p],{behaviorId:made.ids.get('kp'),param1:code,param2:0});
  }
});

test('LisM keeps eight layer IDs and all 463 other bindings, removing only Device E screen_next', () => {
  assert.equal(made.layers.length,8);
  for (const [index,layer] of made.layers.entries()) {
    assert.equal(layer.id,inventory.layers[index].id);
    assert.equal(layer.bindings.length,58);
    layer.bindings.forEach((b,p) => {
      const expected = inventory.layers[index].bindings[p];
      if(index===4 && p===2){
        assert.equal(expected.behavior,'screen_next');
        assert.deepEqual(b,{behaviorId:made.ids.get('none'),param1:0,param2:0});
        return;
      }
      assert.equal(b.behaviorId,made.ids.get(expected.behavior));
      assert.equal(b.param1,expected.params[0] ?? 0);
      assert.equal(b.param2,expected.params[1] ?? 0);
    });
  }
});

test('demo refuses unknown macros and truncated module inputs', () => {
  const broken = structuredClone(definition);
  broken.demo!.layers[0].bindings[0] = '&kp MISSPELLED_MACRO';
  assert.throws(() => demoKeymap(broken,58),/Unknown demo key/);
  assert.throws(() => demoKeymap(definition,42),/truncated/);
});

test('body view hides module input IDs and keeps two body module tiles', () => {
  const sockets = definition.slots.map(slot => ({slot,type:slot.defaultType!,savedType:slot.defaultType!}));
  const view = socketView(definition,definition.layout!,sockets,'demo');
  for (let p=42;p<58;p++) assert.ok(view.hidden.has(p));
  assert.deepEqual(view.tiles.map(t=>t.position),[33,38]);
  assert.equal(Object.keys(definition.slots[0].uses.stick4).join(','),'42,43,44,45');
  assert.ok(!('56' in definition.slots[3].uses.circlepad));
});

test('LisM combo and hold-tap demo uses emitted firmware defaults', () => {
  const settings = mockSettings(made.ids);
  const combos = settings.cormoran__runtime_combo({listCombos:{}}).value.combos;
  assert.equal(combos.length,23);
  assert.equal(combos.filter((c:any)=>c.layerMask & (1<<1)).length,5);
  combos.forEach((c:any,i:number) => {
    assert.deepEqual(c.keyPositions,inventory.combos[i].positions);
    assert.equal(c.timeoutMs,inventory.combos[i].timeout_ms);
    assert.equal(c.requirePriorIdleMs,inventory.combos[i].require_prior_idle_ms);
    assert.equal(c.slowReleaseOverride,inventory.combos[i].slow_release ? 1 : 2);
  });
  const hold = settings.keeb__hold_tap({get:{}}).value.holdTaps;
  assert.equal(hold[0].current.tappingTermMs,220);
  assert.equal(hold[0].current.quickTapMs,-1);
  assert.equal(hold[0].current.requirePriorIdleMs,125);
  assert.equal(hold[1].current.requirePriorIdleMs,-1);
});

test('fixed layer reorder/delete is rejected, including direct demo RPC', async () => {
  const session = mockSession(definition);
  await assert.rejects(session.rpc({keymap:{moveLayer:{startIndex:0,destIndex:1}}} as never),/fixed/);
  await assert.rejects(session.rpc({keymap:{removeLayer:{layerIndex:7}}} as never),/fixed/);
});

test('multiple ZeroShift changes on one side are merged without losing other slots', () => {
  const sockets = definition.slots.map(slot => ({slot,type:slot.defaultType!,savedType:slot.defaultType!}));
  const descriptor = {sides: ['left','right'].map(side=>({side,
    slots:sockets.filter(s=>s.slot.half===side).map(s=>({modes:[{id:0},{id:definition.modules!.find(m=>m.type===s.type)!.zeroshiftMode}]}))}))};
  const writes = moduleWrites(sockets,{'left-stick':'none',jp19:'none'},definition.modules!,descriptor as never);
  assert.deepEqual(writes,[{side:'left',ids:[0,0,7]}]);
  assert.throws(()=>moduleWrites(sockets,{'left-stick':'trackball'},definition.modules!,descriptor as never),/不支持/);
});
