import test from 'node:test';
import assert from 'node:assert/strict';
import keyboard from '../src/keyboards/lism/keyboard.json' with {type:'json'};
import demo from '../src/keyboards/lism/demo.json' with {type:'json'};
import type {KeyboardDefinition} from '../src/lib/definitions.ts';
import {openLisMDemo} from '../src/lib/mock-lism.ts';
import {lismController,LisMController} from '../src/lib/lism-session.ts';

const home=async()=>lismController(await openLisMDemo({...keyboard,demo} as KeyboardDefinition))!;
import {readFileSync} from 'node:fs';
import {encodeOptions,decodeOptions,initialOptions} from '../src/lib/device-options.ts';
import {readExtras,planExtras} from '../src/lib/full-backup.ts';
import {LisMModel,MODEL_BYTES,R26_BYTES} from '../src/lib/lism-model.ts';
import {decodeAdvanced,decodeBackup,migrateImage} from '../src/lib/lism-plus.ts';
import {proposal,describeLayer} from '../src/lib/assistant-tools.ts';
import {waitForHalf} from '../src/update/ota.ts';
for(const role of ['home','work','right']){
 test(role+' schema 2 -> schema 3 retains every old byte after the version header',()=>{
  const b=new Uint8Array(readFileSync(new URL('./fixtures/r25/'+role+'-model.bin',import.meta.url)));
  const old=decodeBackup(2,b),next=migrateImage(old,R26_BYTES);
  assert.deepEqual(next.bytes.slice(12,MODEL_BYTES),b.slice(12));
  assert.ok(!next.bytes.slice(MODEL_BYTES).some(Boolean));
  assert.deepEqual(next.bytes,new Uint8Array(readFileSync(new URL('./fixtures/r26/'+role+'-model.bin',import.meta.url))));
  assert.deepEqual(decodeAdvanced(next),decodeAdvanced(old));
  assert.throws(()=>migrateImage(next,MODEL_BYTES));assert.throws(()=>decodeBackup(2,next.bytes));
 });
}
test('radio settings validate the last byte, host maps, wheel and signed powers',()=>{
 const record=initialOptions();record.power=[8,0,-20];record.layerFlash=true;record.maps[5]=5;
 const b=new Uint8Array(52);b.set(encodeOptions(record),4);
 assert.deepEqual(decodeOptions(b,{boot:4,role:2}).value,record);
 for(const bad of [{name:'abcdefghijklmnop'},{name:'a\0b'},{power:[8,9,0]},{wheel:Array(8).fill(1)},{maps:Array(6).fill(6)}])assert.throws(()=>encodeOptions({...record,...bad}));
 b[51]=7;assert.throws(()=>decodeOptions(b,{boot:4,role:2}));
});
test('R26 saves radio with compare-before-write and independent readback, consent stays local',async()=>{
 const c=await home();await c.status();
 const p=(await c.deviceOptions())!;assert.ok(p);
 const x={...p.value,name:'LisM Home',power:[4,0,-8],layerFlash:true};
 await c.saveOptions(x,p);assert.deepEqual((await c.deviceOptions())!.value,x);
 await assert.rejects(c.saveOptions(p.value,p));
 assert.equal(await c.streamConsent(),false);
 await c.streamConsent(true,false);assert.equal(await c.streamConsent(),true);
 const extras=await readExtras(c);assert.ok(!JSON.stringify(extras).includes('onsent'));
 assert.equal(extras.deviceOptions!.name,'LisM Home');
 const plan=await planExtras(c,{...extras,deviceOptions:p.value},()=>true);
 assert.equal(plan.names.length,1);await plan.apply();assert.deepEqual((await c.deviceOptions())!.value,p.value);
 assert.equal(await c.streamConsent(),true);assert.equal((await c.radio()).links[2],null);
 await c.streamConsent(false,true);assert.equal(await c.streamConsent(),false);
});
test('all four 64-action macros cross the slot boundary and require balanced releases',async()=>{
 const c=await home(),a=await c.advanced();
 const steps=[0x870004,...Array(62).fill(1),0x470004];
 for(let i=0;i<4;i++)a.slots[i].steps=steps;
 await c.updateAdvanced(a);await c.save();
 assert.deepEqual(decodeAdvanced(decodeBackup(3,Uint8Array.from((await c.export()).model))),a);
 for(const invalid of [[0x870004],[0x470004],[0x870004,0x470005],[0x870004,0x70004,0x470004],Array(65).fill(200)]) {
   a.slots[0].steps=invalid;await assert.rejects(c.updateAdvanced(a));
 }
});
test('local assistant only proposes static plain key edits, never profiles or protected controls',async()=>{
 const c=await home();const r=await c.export(),m=new LisMModel(Uint8Array.from(r.model));
 const {keys}=describeLayer(m,0);assert.equal(keys.length,42);
 const change={layer:0,position:keys.findIndex(b=>b.name==='kp'),usage:8};assert.ok(change.position>=0);
 const keysToChange=proposal(m,[change]);assert.throws(()=>proposal(m,[change,change]));
 assert.throws(()=>proposal(m,[{...change,position:42}]));
 assert.throws(()=>proposal(m,[{...change,position:keys.findIndex(b=>b.name==='lt')}]));
 await assert.rejects(c.proposeKeys(keysToChange,r.state,()=>false));
 await c.proposeKeys(keysToChange,r.state,()=>true);
 assert.equal(c.state.flags&2,2);await c.discard();assert.deepEqual((await c.export()).model,r.model);
});
test('sequential update waits on IDENTITY only, rejects a different unit before the next half',async()=>{
 const ticket={role:'left' as const,id:'0000000000000000',build:'0102030405060708',version:26},ok=Uint8Array.from([1,2,3,4,5,6,7,8,0,0,0,0,0,0,0,0]),s=new AbortController();let count=0;
 const r=await waitForHalf(async b=>{assert.equal(b[1],6);if(++count===1)throw Object.assign(Error('offline'),{code:-107});return count===2?new Uint8Array(16):ok;},ticket,s.signal,async()=>{},3);
 assert.equal(r.build,ticket.build);assert.equal(count,3);
 ok[9]=1;await assert.rejects(waitForHalf(async()=>ok,ticket,s.signal,async()=>{},3),/变化/);
 s.abort();await assert.rejects(waitForHalf(async()=>ok,ticket,s.signal,async()=>{},1));
});
