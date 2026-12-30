import {test} from 'node:test';
import {CLIENT_RELEASE} from '../src/lib/client-release.ts';
import assert from 'node:assert/strict';
import {circleEstimate} from '../src/lib/ball-calibration.ts';
import {screenCleanup,isScreenAction} from '../src/lib/lism-keymap-policy.ts';
import {viewBackup} from '../src/lib/view-backup.ts';
import {decodeDiagnostics} from '../src/lib/lism-plus.ts';
import {legendOf} from '../src/lib/appearance.ts';
import {otherBehaviors} from '../src/lib/roles.ts';
import type {ZmkBehavior} from '@4mplelab/keebline-zmk';

test('R8 to R25 read the actual diag version, USB/BLE, no-backlight and history mask',()=>{
  for(const release of [8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25]){
    const d=new Uint8Array(184);
    d.set([2,release,255,5,1,72],8);
    const r=decodeDiagnostics(d);
    assert.equal(r.release,release);
    assert.deepEqual(r.history.map(h=>h.online),[true,false,true,false]);
    assert.equal(r.history[0].samples[0].pct,72);
    d[8]=1;d[10]=0;assert.equal(decodeDiagnostics(d).output,1);
    for(const [p,b] of [[8,5],[9,7],[9,CLIENT_RELEASE+1],[10,101],[11,16],[12,9],[13,115]]){
      const broken=d.slice();broken[p]=b;assert.throws(()=>decodeDiagnostics(broken));
    }
  }
});
test('circle measurements correct only the slow output, accounting for active multipliers',()=>{
  const loop=Array.from({length:100},(_,i)=>({x:Math.cos(i*Math.PI/25)*10,y:Math.sin(i*Math.PI/25)*5}));
  assert.deepEqual(circleEstimate(loop,{x:'1',y:'0.75'}),{x:'1',y:'1.5'});
  assert.deepEqual(circleEstimate(loop.map(({x,y})=>({x:y,y:x})),{x:'0.5',y:'1'}),{x:'1',y:'1'});
  for(const bad of [loop.slice(0,25),loop.map(v=>({...v,y:0})),loop.map(v=>({...v,x:Math.abs(v.x)}))]){
    assert.equal(circleEstimate(bad,{x:'1',y:'1'}),undefined);
  }
});
test('only screen_next is retired, ordinary Page keys, route and recovery survive',()=>{
  const actions=['kp','screen_next','none','kb_route','bootloader','sys_reset','bt','stick_scroll'].map((alias,id)=>({id,alias,name:alias})) as ZmkBehavior[];
  for(const name of ['Next screen','SCREEN_NEXT','screen_next']){
    assert.ok(isScreenAction({alias:'',name}));
  }
  assert.ok(!isScreenAction({alias:'kp',name:'Page Down'}));
  assert.ok(!otherBehaviors(actions).some(b=>b.id===1));
  const layers=[{id:4,bindings:actions.map(({id})=>({behaviorId:id,param1:1,param2:2}))}];
  const writes=screenCleanup(layers,actions);
  assert.deepEqual(writes,[{layerId:4,position:1,binding:{behaviorId:2,param1:0,param2:0}}]);
  layers[0].bindings[1].behaviorId=0;
  assert.deepEqual(screenCleanup(layers,actions),[]);
});
test('appearance backup filters unsupported colours, retains legacy hold colour and 19 mm',()=>{
  const s={look:{theme:'os',layout:'us',size:'m',os:'auto',motion:'os',hold:'red',legend:{combo:'#ABC123',macro:'invalid'}},ball:19,colors:{caps:'#3399CC'}};
  const r=viewBackup(s)!;
  assert.equal(legendOf(r.look,'hold'),'red');assert.equal(legendOf(r.look,'combo'),'#ABC123');
  assert.equal(legendOf(r.look,'macro'),'yellow');
  assert.equal(r.ball,19);assert.equal(r.colors.caps,'#3399CC');
  assert.equal(viewBackup({...s,ball:17}),undefined);
  for(const b of [12,14,19])assert.equal(viewBackup({...s,ball:b})?.ball,b);
});

import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController} from '../src/lib/lism-session.ts';

test('legacy Device E cleanup can be discarded or saved and affects only that binding',async()=>{
  const previous=structuredClone(demo);
  previous.layers[4].bindings[2]='&screen_next';
  const s=await openLisMDemo({...keyboard,demo:previous} as KeyboardDefinition);
  const c=lismController(s)!;
  const ids:number[]=(await s.rpc({behaviors:{listAllBehaviors:{}}}) as any).behaviors.listAllBehaviors.behaviors;
  const actions:ZmkBehavior[]=[];
  for(const id of ids){
    const name=(await s.rpc({behaviors:{getBehaviorDetails:{behaviorId:id}}}) as any).behaviors.getBehaviorDetails.displayName;
    actions.push({id,name,alias:''} as ZmkBehavior);
  }
  const read=async()=>structuredClone((await s.rpc({keymap:{getKeymap:{}}}) as any).keymap.getKeymap.layers);
  const before=await read();
  const writes=screenCleanup(before,actions);
  assert.deepEqual(writes.map(w=>[w.layerId,w.position]),[[4,2]]);
  const w=writes[0];
  const apply=()=>s.rpc({keymap:{setLayerBinding:{layerId:w.layerId,keyPosition:w.position,binding:w.binding}}});
  await apply();await c.discard();assert.deepEqual(await read(),before);
  await apply();await c.save();
  const expected=structuredClone(before);expected[4].bindings[2]=w.binding;
  const after=await read();
  assert.deepEqual(after,expected);
  assert.deepEqual(screenCleanup(after,actions),[]);
});
