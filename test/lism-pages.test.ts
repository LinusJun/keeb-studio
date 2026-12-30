import test from 'node:test';
import assert from 'node:assert/strict';
import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController} from '../src/lib/lism-session.ts';
import {readCombos,readComboSettings,writeCombo,deleteCombo,duplicateOf} from '../src/lib/runtime-behaviors.ts';
import {offsets as O} from '../src/lib/lism-model.ts';

async function home(){
  const s=await openLisMDemo({...keyboard,demo} as KeyboardDefinition);
  const c=lismController(s)!;
  const combo={call:(r:object)=>c.custom('cormoran__runtime_combo',null,r)} as any;
  const read=async()=>{const cfg=await readComboSettings(combo);return readCombos(combo,cfg.maxCombo,cfg.perComboOnly);};
  return {s,c,combo,read};
}

test('LisM demo and physical adapter share full eight-layer inventory and per-combo settings',async()=>{
  const {c,s,combo,read}=await home();
  assert.equal(c.demo,true);assert.equal(c.state.role,1);
  const ids=(await s.rpc({behaviors:{listAllBehaviors:{}}}) as any).behaviors.listAllBehaviors.behaviors;
  for(const id of ids)assert.doesNotMatch((await s.rpc({behaviors:{getBehaviorDetails:{behaviorId:id}}}) as any).behaviors.getBehaviorDetails.displayName,/status led|US\/JIS/i);
  const layers=(await s.rpc({keymap:{getKeymap:{}}}) as any).keymap.getKeymap.layers;
  assert.equal(layers.length,8);assert.ok(layers.every((x:any)=>x.bindings.length===58));
  assert.equal((await readComboSettings(combo)).perComboOnly,true);
  const list=await read();assert.equal(list.length,23);
  assert.equal(list.filter(x=>x.layerMask===2 && x.timeoutMs===50).length,5);
  for(const id of ['cormoran__runtime_macro','cormoran__runtime_tap_dance','cormoran_rip','keeb__status_led'])assert.ok(!s.find(id));
});

test('disabled LisM combo remains allocated, named and restorable after another slot is added',async()=>{
  const {c,combo,read}=await home();
  const first=(await read())[0],off={...first,name:'保留',enabled:false,timeoutMs:5,requirePriorIdleMs:-1};
  await writeCombo(combo,off,true); await c.save();
  const list=await read();
  assert.equal(list.length,23);assert.deepEqual(list[0],off);
  const fresh={...first,index:23,name:'测试',timeoutMs:2000};
  assert.equal(duplicateOf(fresh,list),null);
  await writeCombo(combo,fresh,true);await c.save();
  assert.equal((await read())[0].name,'保留');
  assert.ok(duplicateOf(first,await read()));
  await deleteCombo(combo,23);await writeCombo(combo,first,true);
  assert.equal((await read())[0].name,first.name);
  await c.discard(); assert.deepEqual((await read())[0],off);assert.equal((await read()).length,24);
});

test('invalid per-combo inputs fail without replacing data or reducing the slot count',async()=>{
  const {c,combo,read}=await home(),first=(await read())[0];
  for(const bad of [{timeoutMs:0},{timeoutMs:4},{timeoutMs:2001},{requirePriorIdleMs:-2},{keys:[4,4]},{name:'中'.repeat(11)}]){
    await assert.rejects(writeCombo(combo,{...first,...bad},true));
  }
  assert.deepEqual((await read())[0],first);assert.equal((await c.inspect()).flags,1);
  await assert.rejects(readCombos({call:async()=>{throw Error('read failed');}} as any,32,true),/read failed/);
});

test('generic upstream combo tombstones remain free and large inventories never invoke listCombos',async()=>{
  const client={call:async({getCombo}:{getCombo:{index:number}})=>{
    assert.ok(getCombo);return {value:{combo:{source:2,enabled:false,keyPositions:[1,2]}}};
  }} as any;
  assert.deepEqual(await readCombos(client,32),[]);
});

test('simultaneous module, pointer, timing and binding edits survive complete backup and discard',async()=>{
  const {c,s,combo,read}=await home();
  const original=await c.export();
  const row=(await read())[0];
  await writeCombo(combo,{...row,enabled:false},true);
  const hold=(await c.custom('keeb__hold_tap',null,{list:{}}) as any).value.holdTaps[0];
  await c.custom('keeb__hold_tap',null,{set:{name:hold.name,params:{...hold.current,tappingTermMs:276}}});
  await s.rpc({keymap:{setLayerBinding:{layerId:3,keyPosition:57,binding:{behaviorId:1,param1:0x7001b,param2:0}}}} as any);
  await c.setPointer({numerator:4,denominator:3,scroll:11,snap:false});
  await c.saveAll(async()=>{await c.custom('zeroshift__v1',null,[2,0,4,0,7]);});
  const saved=await c.export();
  assert.equal(saved.format,'linus-lism-demo');assert.equal(saved.model[O.modules+2],0);assert.equal(saved.state.flags,1);
  await c.loadDefaults();assert.deepEqual((await c.export()).model,original.model);assert.equal((await c.inspect()).flags,3);
  await c.discard();assert.deepEqual((await c.export()).model,saved.model);
  const next=await home();await next.c.import(saved);assert.deepEqual((await next.c.export()).model,saved.model);
  assert.equal((await next.read())[0].enabled,false);
  assert.equal((await next.s.rpc({keymap:{getKeymap:{}}}) as any).keymap.getKeymap.layers[3].bindings[57].param1,0x7001b);
  await next.c.discard();assert.deepEqual((await next.c.export()).model,original.model);
});

test('demo rejects real, foreign-role and damaged backups without changing state',async()=>{
  const {c}=await home(),backup=await c.export();
  const damaged=structuredClone(backup);damaged.model[O.snap]=8;
  for(const data of [{...backup,role:3},{...backup,format:'linus-lism'},damaged])await assert.rejects(c.import(data));
  assert.deepEqual((await c.export()).model,backup.model);assert.equal((await c.inspect()).flags,1);
});

test('restore guards cover unsaved edits, stale confirmations, detached sessions and queued changes', async()=>{
  const {c}=await home(),initial=await c.export();
  const original=c.state;
  await c.setPointer({numerator:2,denominator:1,scroll:16,snap:true});
  await assert.rejects(c.import(initial),/未保存/);
  await assert.rejects(c.loadDefaults(),/未保存/);
  assert.equal((await c.pointer()).numerator,2);
  await c.save();
  await assert.rejects(c.import(initial,original),/配置已变化/);
  await assert.rejects(c.loadDefaults(c.state,()=>false),/配置已变化/);
  const change=c.setPointer({numerator:5,denominator:1,scroll:16,snap:true});
  const replace=c.import(initial);
  await change;await assert.rejects(replace,/配置已变化|未保存/);
  assert.equal((await c.pointer()).numerator,5);
});
