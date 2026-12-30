import test from 'node:test';
import assert from 'node:assert/strict';
import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController} from '../src/lib/lism-session.ts';
import {factoryAdvanced,decodeBackup,decodeAdvanced,decodeHardware,decodeDiagnostics} from '../src/lib/lism-plus.ts';
import {R7_BYTES,R26_BYTES as MODEL_BYTES} from '../src/lib/lism-model.ts';
const home=async()=>lismController(await openLisMDemo({...keyboard,demo} as KeyboardDefinition))!;
test('R8 all six advanced settings round trip without modifying ordinary bindings',async()=>{
  const c=await home(),before=await c.export(),a=await c.advanced();
  assert.deepEqual(a,factoryAdvanced());
  a.slots[0]={name:'复制',interval:50,steps:[0x1070006,100,0x1070019]};
  a.slots[4]={name:'双击',interval:200,steps:[0x70004,0x70029]};
  Object.assign(a,{ledMode:2,ledPower:55,color:6,brightness:42,dim:4,page:1,dimAfter:160,auto:6,cpi:1520,sleep:60,idle:60});
  a.aliases[2]='工作';a.profileLayers[2]=2;await c.updateAdvanced(a);
  assert.equal((await c.hardware()).cpi,1520);assert.equal(c.state.flags&2,2);
  await c.save();const b=await c.export();
  assert.equal(b.model.length,MODEL_BYTES);assert.equal(b.schema,3);assert.deepEqual(b.model.slice(0,R7_BYTES),before.model.slice(0,R7_BYTES));
  const d=await home();await d.import(b);assert.deepEqual(await d.advanced(),a);
  await d.discard();assert.deepEqual(await d.advanced(),factoryAdvanced());
});
test('R7 image keeps every legacy byte after the fixed header',async()=>{
  const c=await home(),backup=await c.export(),old=Uint8Array.from(backup.model.slice(0,R7_BYTES));
  const h=new DataView(old.buffer);h.setUint16(4,1,true);h.setUint32(8,R7_BYTES,true);
  const model=decodeBackup(1,old);assert.deepEqual(model.bytes.slice(12,R7_BYTES),old.slice(12));
  assert.deepEqual(decodeAdvanced(model),factoryAdvanced());
  assert.throws(()=>decodeBackup(2,old));assert.throws(()=>decodeBackup(1,old.slice(1)));
});
test('R8 rejects stale actions, bad hardware ranges, oversized and recursive steps',async()=>{
  const c=await home(),a=await c.advanced();
  for(const patch of [{cpi:1200},{sleep:2},{idle:5},{color:0},{ledMode:3},{auto:7},{brightness:101},{aliases:Array(5).fill('六个中文字符')}]){
    await assert.rejects(c.updateAdvanced(patch));
  }
  for(const [i,steps] of [[0,[0]],[0,[0x000c00e9]],[0,Array(65).fill(0x70004)],[4,[40]],[5,Array(5).fill(0x70004)]] as [number,number[]][]){
    a.slots[i].steps=steps;await assert.rejects(c.updateAdvanced(a));a.slots[i].steps=[];
  }
  assert.deepEqual(await c.advanced(),factoryAdvanced());
  const old=c.state.revision;await c.updateAdvanced({cpi:608},old);await assert.rejects(c.updateAdvanced({cpi:4826},old));
  assert.throws(()=>decodeHardware(new Uint8Array(12)));
});
test('pairing actions are separate from save and require a fresh slot confirmation',async()=>{
  const c=await home();let h=await c.hardware();
  await c.profile(1,1,h.token);await assert.rejects(c.profile(3,1,h.token));
  h=await c.hardware();assert.equal(h.active,1);assert.equal(h.online,2);
  await c.profile(2,1,h.token);h=await c.hardware();assert.equal(h.paired,3);assert.equal(h.online,0);
  await assert.rejects(c.profile(3,0,h.token));h=await c.hardware();
  await c.profile(3,1,h.token);assert.equal((await c.hardware()).paired,1);
  await c.save();assert.equal((await c.hardware()).paired,1);
});

test('R8 per-slot layer choices and battery readings remain bounded',async()=>{
  const c=await home(),d=await c.diagnostics();
  assert.equal(d.release,30);assert.equal(d.history[0].samples.length,4);assert.equal(d.history[1].samples[0].pct,69);
  assert.equal((await c.layerNames()).length,8);
  await c.updateAdvanced({profileLayers:[0,1,2,3,8]});
  await assert.rejects(c.updateAdvanced({profileLayers:[0,1,2,3,9]}));
  assert.throws(()=>decodeDiagnostics(new Uint8Array(100)));
  assert.equal((await c.export()).model.length,11424);
});
