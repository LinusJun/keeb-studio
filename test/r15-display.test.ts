import test from 'node:test';
import assert from 'node:assert/strict';
import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController,LisMController} from '../src/lib/lism-session.ts';

const home=async()=>lismController(await openLisMDemo({...keyboard,demo} as KeyboardDefinition))!;
test('R27 starts live and display choices are per receiver, independent of layer edits and Studio save',async()=>{
  const x=await home(),y=await home();
  assert.equal((await x.diagnostics()).release,27);
  assert.equal(await x.readDisplay(),1);
  const snapshot=await x.export();
  for(const [next,expected] of [[0,1],[1,0],[3,1],[2,3],[3,2],[0,3],[1,0]]){
    assert.equal(await x.saveDisplay(next,expected),next);
    assert.equal(await x.readDisplay(),next);
  }
  assert.equal(await y.readDisplay(),1);
  assert.deepEqual(await x.export(),snapshot);
});
test('R15 stale, invalid and cancelled assignments never update the screen',async()=>{
  const c=await home();
  assert.equal(await c.readDisplay(),1);
  await assert.rejects(c.saveDisplay(0,3),/变化/);
  for (const n of [-1,4,3.1,NaN,Infinity])await assert.rejects(c.saveDisplay(n,1),/无效/);
  await assert.rejects(c.saveDisplay(0,1,()=>false));
  assert.equal(await c.readDisplay(),1);
});
function fake(role:number,answers:number[][]){
  const ops:number[]=[];
  const c=new LisMController({async custom(_id:string,_codec:unknown,b:Uint8Array){
    ops.push(b[0]);
    const data=answers.shift()??[];
    const out=new Uint8Array(32+data.length);
    [0,1,1,1,1,1,role,10592].forEach((n,i)=>new DataView(out.buffer).setUint32(4*i,n,true));
    out.set(data,32);return out;
  }} as any);
  c.state={boot:1,revision:1,persisted:1,generation:1,flags:1,role,size:10592};
  return {c,ops};
}
test('R15 right standalone never requests display operations',async()=>{
  const {c,ops}=fake(3,[]);
  await assert.rejects(c.readDisplay());await assert.rejects(c.saveDisplay(1,0));assert.deepEqual(ops,[]);
});
test('R15 Work validates readback version, content and confirmation',async()=>{
  const {c,ops}=fake(2,[[1,3,1,0],[1,3,0,0]]);
  await assert.rejects(c.saveDisplay(1,0),/确认/);assert.deepEqual(ops,[20,19]);
  for (const bad of [[],[1,3,0],[1,3,4,0],[1,0,0,0],[2,3,1,0],[1,3,1,1],[1,3,0,0,0]])
    await assert.rejects(fake(2,[bad]).c.readDisplay(),/无效/);
});

test('R27 palette round trip is separate from saved layout, 19 mm option and keymap',async()=>{
  const x=await home(),y=await home();
  const before=await x.export();
  assert.equal(await x.readPalette(),1);
  for (const flags of [3,2,0,1]){
    await x.saveDisplay(flags,await x.readDisplay());
    for(const value of [0,1,1,0]){
      assert.equal(await x.savePalette(value,await x.readPalette()),value);
      assert.equal(await x.readPalette(),value);
      assert.equal(await x.readDisplay(),flags);
      assert.equal(await y.readPalette(),1);
    }
  }
  assert.deepEqual(await x.export(),before);
});
test('R27 rejects stale, cancelled and unsupported palette settings',async()=>{
  const x=await home();
  await assert.rejects(x.savePalette(0,0),/变化/);
  await assert.rejects(x.savePalette(0,1,()=>false));
  for(const n of [-1,2,0.5,NaN,Infinity])await assert.rejects(x.savePalette(n,1),/无效/);
  assert.equal(await x.readPalette(),1);
  const {c,ops}=fake(3,[]);
  await assert.rejects(c.readPalette());await assert.rejects(c.savePalette(1,0));
  assert.deepEqual(ops,[]);
});
test('R27 checks returned palette and verifies saved state independently',async()=>{
  for (const bad of [[],[1,3,1,0],[1,1,2,0],[2,1,0,0],[1,1,0,1],[1,1,0,0,0]])
    await assert.rejects(fake(1,[bad]).c.readPalette(),/无效/);
  const {c,ops}=fake(2,[[1,1,0,0],[1,1,1,0]]);
  await assert.rejects(c.savePalette(0,1),/确认/);assert.deepEqual(ops,[22,21]);
});
