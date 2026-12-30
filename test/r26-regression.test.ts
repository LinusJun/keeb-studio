import test from 'node:test';
import assert from 'node:assert/strict';
import {LisMController,wrapLisMSession,lismController} from '../src/lib/lism-session.ts';
import {LisMModel,MODEL_BYTES,offsets as O,changedChunks} from '../src/lib/lism-model.ts';

import {encodeAdvanced,factoryAdvanced} from '../src/lib/lism-plus.ts';
function fixture(){const b=new Uint8Array(MODEL_BYTES),v=new DataView(b.buffer);v.setUint32(0,0x434d534c,true);v.setUint16(4,2,true);v.setUint32(8,MODEL_BYTES,true);
 const m=new LisMModel(b);m.u16(O.yNumerator,1);m.u16(O.yDenominator,1);encodeAdvanced(m,factoryAdvanced());m.nameIndex('key_press');m.nameIndex('none');
 for(let l=0;l<8;l++){m.text(O.layers+l*24,24,`L${l}`);for(let p=0;p<58;p++)m.setBinding(LisMModel.position(l,p),{name:'key_press',param1:0x70004+(p%26),param2:0});}
 m.i32(O.holdtap,220);m.i32(O.holdtap+4,-1);m.i32(O.holdtap+8,125);m.i32(O.holdtap+12,1);
 m.i32(O.holdtap+20,200);m.i32(O.holdtap+24,300);m.i32(O.holdtap+28,-1);m.i32(O.holdtap+32,2);
 m.bytes.set([1,1,1,1],O.modules);m.u16(O.numerator,1);m.u16(O.denominator,1);m.u16(O.scroll,16);m.bytes[O.snap]=1;return m.bytes;
}
function device(seed?:Uint8Array){let active=seed??fixture(),saved=active.slice(),draft:Uint8Array|undefined,token=0;let revision=1,persisted=1,generation=0;
 const api={reads:[] as number[],role:1,boot:123,busy:false,failSave:false,saves:0,mixSaved:false,applyCount:0,
  get active(){return active;}, get saved(){return saved;},
  externalChange(){revision++;},
  session:{name:'LisM Home',find:(id:string)=>id==='linus__lism_v1'?{}:undefined,onLock:()=>()=>{},onClose:()=>()=>{},subscribe:()=>()=>{},close:async()=>{},rpc:async(r:unknown)=>({forwarded:r}),
   custom:async(_id:string,_codec:unknown,b:Uint8Array)=>{const v=new DataView(b.buffer,b.byteOffset,b.length),op=b[0],offset=v.getUint32(12,true),t=v.getUint32(16,true);let data=new Uint8Array(),err=0;
    if(op&& (v.getUint32(4,true)!==api.boot||v.getUint32(8,true)!==revision))err=-116;
    else if(op===1||op===8||op===12){api.reads.push(op);data=(op===12?saved:op===8?fixture():active).slice(offset,offset+256);if(api.mixSaved&&op===12&&offset===O.modules)generation++;}
    else if(op===11&&offset===0){data=new Uint8Array(72);new DataView(data.buffer).setUint32(0,7,true);data.set(new TextEncoder().encode('key_press'),4);new DataView(data.buffer).setUint32(36,9,true);data.set(new TextEncoder().encode('none'),40);}
    else if(op===2){draft=active.slice();token=54321;data=new Uint8Array(4);new DataView(data.buffer).setUint32(0,token,true);}
    else if(op===3||op===4||op===9){if(!draft||t!==token)err=-116;else if(op===3)draft.set(b.slice(20),offset);else if(op===9)draft=undefined;else if(api.busy){draft=undefined;err=-16;}else{active=draft;draft=undefined;revision++;api.applyCount++;}}
    else if(op===5){if(api.failSave)err=-5;else{if(!Buffer.from(active).equals(Buffer.from(saved))){saved=active.slice();generation++;api.saves++;}persisted=revision;}}
    else if(op===6||op===7){active=op===6?saved.slice():fixture();revision++;}
    const out=new Uint8Array(32+data.length),r=new DataView(out.buffer);r.setInt32(0,err,true);
    [api.boot,revision,persisted,generation,1|(Buffer.from(active).equals(Buffer.from(saved))?0:2),api.role,MODEL_BYTES].forEach((n,i)=>r.setUint32(4+i*4,n,true));out.set(data,32);return out;
   }} };
 return api;
}
import { readFileSync } from 'node:fs';
for(const [role,id] of [['home',1],['work',2],['right',3]] as const){
const img=()=>new Uint8Array(readFileSync(new URL('./fixtures/r25/'+role+'-model.bin',import.meta.url)));
test(role+' | 200 reads of sleep settings use one complete model, no peripheral RPC',async()=>{
 const d=device(img());d.role=id;const c=new LisMController(d.session);await c.status();
 for(let i=0;i<200;i++){const x=await c.advanced();assert.equal(x.sleep,120);assert.equal(x.idle,300)}
 assert.equal(d.reads.filter(o=>o===1).length,Math.ceil(MODEL_BYTES/256));assert.equal(d.saves,0)
});
test(role+' | module gates P1/P2 read from controller without contacting either half',async()=>{
 const d=device(img());d.role=id;const c=new LisMController(d.session);await c.status();
 const left=await c.custom('zeroshift__v1',null,[1,0]),right=await c.custom('zeroshift__v1',null,[1,1]);
 assert.equal(left.length,10);assert.equal(right.length,6);assert.ok(d.reads.every(op=>op===1||op===12));
 assert.equal(d.saves,0);
});
test(role+' | XY swap and ratio read after save, discard and simulated reconnect',async()=>{
 const d=device(img());d.role=id;const c=new LisMController(d.session);await c.status();
 const before=await c.pointer(),desired={...before,numerator:1,denominator:1,yNumerator:183,yDenominator:100,swapXY:true};
 await c.setPointer(desired);await c.save();const fresh=new LisMController(d.session);await fresh.status();
 assert.deepEqual(await fresh.pointer(),desired);
 await fresh.setPointer({...desired,yNumerator:120});await fresh.discard();assert.deepEqual(await fresh.pointer(),desired)
});
test(role+' | diagnostic: clearing macro steps detaches the existing slot binding',async()=>{
 const model=new LisMModel(img());const pos=LisMModel.position(0,10);
 model.setBinding(pos,{name:'lism_macro',param1:0,param2:0});
 const d=device(model.bytes);d.role=id;const c=new LisMController(d.session);await c.status();
 const slots=(await c.advanced()).slots;
 for(const steps of [[0x70004],[],[0x70005]]){slots[0]={name:steps.length?'test':'',interval:50,steps};await c.updateAdvanced({slots});await c.save();
 const round=new LisMModel(Uint8Array.from((await c.export()).model));assert.equal(round.binding(pos).name,steps[0]===0x70004?'lism_macro':'none');assert.equal(round.binding(pos).param1,0);}
});
test(role+' | diagnostic: clearing tap dance steps detaches the existing slot binding',async()=>{
 const model=new LisMModel(img());const pos=LisMModel.position(0,10);
 model.setBinding(pos,{name:'lism_tap',param1:0,param2:0});
 const d=device(model.bytes);d.role=id;const c=new LisMController(d.session);await c.status();
 const slots=(await c.advanced()).slots;
 for(const steps of [[0x70004],[],[0x70005]]){slots[4]={name:steps.length?'test':'',interval:200,steps};await c.updateAdvanced({slots});await c.save();
 const round=new LisMModel(Uint8Array.from((await c.export()).model));assert.equal(round.binding(pos).name,steps[0]===0x70004?'lism_tap':'none');assert.equal(round.binding(pos).param1,0);}
});
}
test('saved combo deletion stays deleted after a new session with the same simulated device', async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();
 const id='cormoran__runtime_combo',combo={index:31,keyPositions:[1,2],behavior:{behaviorId:7,param1:0x70029,param2:0},layerMask:2,enabled:true,timeoutMs:50};
 await c.custom(id,null,{setCombo:combo});await c.save();await c.custom(id,null,{deleteCombo:{index:31}});await c.save();
 const fresh=new LisMController(d.session);await fresh.status();await fresh.discard();const list:any=await fresh.custom(id,null,{listCombos:{}});assert.equal(list.value.combos.length,0)
});

