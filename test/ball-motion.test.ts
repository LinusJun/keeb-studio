import test from 'node:test';
import assert from 'node:assert/strict';
import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController,LisMController} from '../src/lib/lism-session.ts';
import {decodeMotion,decodeMoves,packMotion} from '../src/lib/ball-motion.ts';
import {tune,roundsOf,ROUNDS,turned,angleWith,type Axis,type Move} from '../src/lib/ball-tune.ts';

const home=async()=>lismController(await openLisMDemo({...keyboard,demo} as KeyboardDefinition))!;
test('R24 all signed angles, strict strengths and wire headers',()=>{
  for(let angle=-180;angle<=180;angle++)for(const strength of [0,40,60,80]){
    const buf=new Uint8Array(11).subarray(3);
    buf.set([1,4,12,48]);new DataView(buf.buffer,3).setUint32(4,packMotion({angle,strength}),true);
    assert.deepEqual(decodeMotion(buf),{angle,strength});
  }
  for(const angle of [-181,2.3,181,Infinity])assert.throws(()=>packMotion({angle,strength:60}));
  for(const strength of [1,-80,30,50,81,100,65536])assert.throws(()=>packMotion({angle:0,strength}));
  assert.throws(()=>decodeMotion(Uint8Array.of(1,4,12,48,0,0,0,1)));
  assert.throws(()=>decodeMotion(Uint8Array.of(1,4,12,48)));
});
test('R24 capture accepts a full report and rejects truncated, mixed or fake sessions',()=>{
  const b=new Uint8Array(248);b.set([1,48,32,0,94,0,0,0,0xff,0xff,1,0,7]);
  const f=decodeMoves(b,94,100,true);
  assert.equal(f.moves.length,48);assert.deepEqual(f.moves[0],[107,1,-1]);assert.equal(f.remaining,32);
  assert.throws(()=>decodeMoves(b,94,0,false));
  assert.throws(()=>decodeMoves(b,95,0,true));
  assert.throws(()=>decodeMoves(b.slice(0,-1),94,0,true));
  b[2]=33;assert.throws(()=>decodeMoves(b,94,0,true));
});
test('R24 sample replay through RPC, no write on cancel, no change to snapshot, preset, game or other controller',async()=>{
  const c=await home(),work=await home(), saved=(await c.readMotion())!;
  const initial=await c.export(),p=await c.pointer(),game=await c.gameHold();
  assert.equal(packMotion(saved),0);
  const tracks:Record<Axis,Move[]>={h:[],v:[]};
  for(const axis of ['v','h'] as const){
    await c.measureBall(25,17,saved);
    const track=tracks[axis];
    for(let i=0;i<28;i++){
      const d=await c.measureBall(26,17,saved,track.at(-1)?.[0]);
      track.push(...d.moves);
      if(roundsOf(track,axis)>=ROUNDS[axis])break;
    }
    assert.ok(roundsOf(track,axis)>=ROUNDS[axis]);
  }
  await c.measureBall(27,17,saved);
  await assert.rejects(c.measureBall(26,17,saved));
  assert.equal(packMotion((await c.readMotion())!),0);
  const t=tune(tracks.v,tracks.h)!;
  assert.equal(t.turn,3);assert.equal(t.strength,60);assert.ok(t.after<t.before);
  const active=await c.saveMotion({angle:t.turn,strength:t.strength},saved);
  const again=tune(turned(tracks.v,3),turned(tracks.h,3))!;
  // The turned stroke endpoint can differ by one sensor count. Re-tuning must not add 3° twice.
  assert.ok(Math.abs(angleWith(3,again.turn,false)-t.turn)<=1);
  await assert.rejects(c.saveMotion({angle:0,strength:0},saved));
  await assert.rejects(c.saveMotion(saved,active,()=>false));
  await assert.rejects(c.saveMotion(saved,{...active,role:active.role+1}));
  assert.deepEqual(await c.readMotion(),active);
  assert.equal(packMotion((await work.readMotion())!),0);
  assert.deepEqual((await c.export()).model,initial.model);
  assert.deepEqual(await c.pointer(),p);assert.deepEqual(await c.gameHold(),game);
});
test('R23 controllers never receive R24 calibration requests, even with an updated app',async()=>{
  const c=await home(),calls:number[]=[];
  const fake=new LisMController({custom:async(id:string,codec:any,b:Uint8Array)=>{
    calls.push(b[0]);
    const result=await c.session.custom(id,codec,b) as Uint8Array;
    if(b[0]===15)result[32+9]=23;
    return result;
  }} as any);
  fake.state=c.state;
  assert.equal(await fake.readMotion(),null);assert.deepEqual(calls,[15]);
});
test('R24 must re-read both fields after writing',async()=>{
  const c=await home();
  const fake=new LisMController({custom:async(id:string,codec:any,b:Uint8Array)=>{
    const bytes=await c.session.custom(id,codec,b) as Uint8Array;
    if(b[0]===23)bytes[36]^=1;
    return bytes;
  }} as any);
  fake.state=c.state;
  const v=(await c.readMotion())!;
  await assert.rejects(fake.saveMotion({angle:-27,strength:40},v),/回读/);
});
