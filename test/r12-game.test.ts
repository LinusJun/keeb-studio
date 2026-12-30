import test from 'node:test';
import assert from 'node:assert/strict';
import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController,LisMController} from '../src/lib/lism-session.ts';
import {packGamePair,unpackGamePair,decodeGameReply} from '../src/lib/game-hold.ts';
const home=async()=>lismController(await openLisMDemo({...keyboard,demo} as KeyboardDefinition))!;
const initial={F:{enabled:true,ms:1500},Z:{enabled:true,ms:1500}};
const alt={F:{enabled:false,ms:3000},Z:{enabled:true,ms:1200}};

test('R12 two independent switches and 46 timings round-trip as little-endian words',()=>{
  assert.equal(packGamePair(initial),0x85dc85dc);
  for(const enabled of [true,false])for(let ms=500;ms<=5000;ms+=100){
    const v={F:{enabled,ms},Z:{enabled:!enabled,ms:5500-ms}};
    assert.deepEqual(unpackGamePair(packGamePair(v)),v);
  }
  for(const ms of [0,499,550,5001,NaN,Infinity])assert.throws(()=>packGamePair({...initial,Z:{enabled:true,ms}}));
  for(const bytes of [[1,3,250,0,208,135,208],[1,3,250,0,208,135,0,0],[2,3,250,0,208,135,208,135],[1,1,250,0,208,135,208,135]])
    assert.throws(()=>decodeGameReply(Uint8Array.from(bytes)));
});
test('R12 save is scoped to current receiver and separate from keymap save, factory restore and backup',async()=>{
  const c=await home(),d=await home(),stock=await c.export();
  assert.deepEqual(await c.gameHold(),{windowMs:250,settings:initial,release:27});
  const first={...initial,F:alt.F};
  assert.deepEqual((await c.saveGameHold(first,initial)).settings,first);
  assert.deepEqual((await c.saveGameHold(alt,first)).settings,alt);
  assert.deepEqual((await d.gameHold())?.settings,initial);
  assert.deepEqual((await c.export()).model,stock.model);
  await c.loadDefaults();await c.save();await c.import(stock);await c.save();
  assert.deepEqual((await c.gameHold())?.settings,alt);
  await assert.rejects(c.saveGameHold(initial,first),/已变化/);
  assert.deepEqual((await c.gameHold())?.settings,alt);
});
test('R11 devices are never offered a settings write by the panel',async()=>{
  const c=await home(),calls:number[]=[];
  const legacy=new LisMController({custom:async(id:string,codec:any,b:Uint8Array)=>{
    calls.push(b[0]);const reply=await c.session.custom(id,codec,b) as Uint8Array;
    if(b[0]===15)reply[41]=11;
    return reply;
  }} as any);
  await legacy.status();assert.equal(await legacy.gameHold(),null);assert.deepEqual(calls,[0,15]);
});
test('R12 settings write checks stale settings and re-reads both keys before acknowledging',async()=>{
  const c=await home(),calls:number[]=[];
  const other=new LisMController({custom:async(id:string,codec:any,b:Uint8Array)=>{
    calls.push(b[0]);const out=await c.session.custom(id,codec,b) as Uint8Array;
    if(b[0]===17)new DataView(out.buffer,out.byteOffset,out.length).setUint32(36,packGamePair(initial),true);
    return out;
  }} as any);
  await other.status();await assert.rejects(other.saveGameHold(alt,initial),/读回不匹配/);assert.deepEqual(calls,[0,18,17]);
});

test('R14 differentiates a revision-zero R12 startup failure from a busy key and blocks OTA',async()=>{
  let ready=false;
  const ops:number[]=[];
  const control=new LisMController({custom:async(_id:string,_codec:unknown,b:Uint8Array)=>{
    ops.push(b[0]);
    const out=new Uint8Array(32),v=new DataView(out.buffer);
    [b[0]===0?0:-11,87,+ready,+ready,0,+ready,2,10592].forEach((n,i)=>v.setInt32(4*i,n,true));
    return out;
  }} as any);
  assert.equal((await control.status()).role,2);
  await assert.rejects(control.advanced(),/R27 UF2/);
  await assert.rejects(control.ota(new Uint8Array(10)),/就绪/);
  assert.equal(ops.includes(16),false);
  ready=true;
  await assert.rejects(control.advanced(),/松开按键/);
});

test('full model reports actual read progress and clears it on both success and interruption',async()=>{
  const demoImage=Uint8Array.from((await (await home()).export()).model);
  let interrupted=false;
  const c=new LisMController({custom:async(_id:string,_codec:unknown,b:Uint8Array)=>{
    const off=new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(12,true);
    if(interrupted && off>=256)throw Error('connection lost');
    const out=new Uint8Array(32+(b[0]===1?Math.min(demoImage.length-off,256):0)),v=new DataView(out.buffer);
    if(b[0]===1)out.set(demoImage.subarray(off,off+256),32);
    [0,87,1,1,0,1,2,demoImage.length].forEach((n,i)=>v.setInt32(4*i,n,true));
    return out;
  }} as any);
  const seen:(number|null)[]=[];
  const unsubscribe=c.onReadProgress(()=>seen.push(c.readProgress()));
  await c.export();
  assert.equal(seen.length,Math.ceil(demoImage.length/256)+2);
  assert.deepEqual(seen.slice(-2),[100,null]);
  interrupted=true;
  await assert.rejects(c.export(),/connection lost/);
  assert.deepEqual(seen.slice(-3),[0,2,null]);
  unsubscribe();
});
