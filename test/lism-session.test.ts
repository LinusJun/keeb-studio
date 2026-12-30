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
function device(){let active=fixture(),saved=active.slice(),draft:Uint8Array|undefined,token=0;let revision=1,persisted=1,generation=0;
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
test('real LisM pointer control works without advertising generic RIP and never uses demo state', async()=>{
 const d=device(),wrapped=await wrapLisMSession(d.session),control=lismController(wrapped)!;
 assert.ok(control);assert.equal(wrapped.find('cormoran_rip'),undefined);assert.equal('demo' in control,false);
 const options={numerator:3,denominator:2,yNumerator:3,yDenominator:2,scroll:10,snap:false};
 await control.setPointer(options);assert.deepEqual(await control.pointer(),options);assert.equal(d.saves,0);
 assert.equal((await wrapped.rpc({keymap:{checkUnsavedChanges:true}}) as any).keymap.checkUnsavedChanges,true);
 await control.save();await control.setPointer({...options,scroll:4});await control.discard();
 assert.deepEqual(await control.pointer(),options);assert.equal(d.saves,1);
});
test('one key edit preserves all other 463 bindings; save and reconnect roundtrip',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();const before=d.active.slice();
 await c.rpc({keymap:{setLayerBinding:{layerId:7,keyPosition:57,binding:{behaviorId:9,param1:0,param2:0}}}});
 assert.equal(d.applyCount,1);const p=LisMModel.position(7,57);assert.deepEqual(d.active.slice(0,p),before.slice(0,p));assert.deepEqual(d.active.slice(p+12),before.slice(p+12));
 assert.equal(new LisMModel(d.active).binding(p).name,'none');assert.notDeepEqual(d.active,d.saved);await c.save();assert.deepEqual(d.active,d.saved);
 const re=new LisMController(d.session);await re.status();assert.deepEqual((await re.export()).model,[...d.saved]);
});
test('BUSY rejects held-key edit without partially changing live keymap',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();const before=d.active.slice();d.busy=true;
 await assert.rejects(c.rpc({keymap:{setLayerBinding:{layerId:0,keyPosition:1,binding:{behaviorId:9,param1:0,param2:0}}}}),/松开/);assert.deepEqual(d.active,before);assert.equal(d.applyCount,0);
});
test('stale revision cannot apply a cached draft to another configuration',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();await c.pointer();d.externalChange();
 await assert.rejects(c.setPointer({numerator:2,denominator:1,scroll:16,snap:true}),/其他会话/);assert.equal(d.applyCount,0);
});
test('signed holdtap sentinels and explicit persist are retained',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();const first=await c.custom('keeb__hold_tap',null,{list:{}});
 assert.equal((first as any).value.holdTaps[0].current.quickTapMs,-1);assert.equal((first as any).value.holdTaps[1].current.requirePriorIdleMs,-1);
 await c.custom('keeb__hold_tap',null,{set:{name:'mod_tap',params:{...(first as any).value.holdTaps[0].current,tappingTermMs:250},persist:true}});
 assert.equal(new LisMModel(d.saved).i32(O.holdtap),250);assert.equal(d.saves,1);
});
test('batch commits once, and persistence failure keeps device dirty',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();
 await c.saveAll(async()=>{await c.setPointer({numerator:2,denominator:1,scroll:12,snap:false});await c.save();await c.setPointer({numerator:3,denominator:1,scroll:12,snap:false});await c.save();});
 assert.equal(d.saves,1);assert.equal(new LisMModel(d.saved).u16(O.numerator),3);
 d.failSave=true;await assert.rejects(c.saveAll(async()=>{await c.setPointer({numerator:4,denominator:1,scroll:12,snap:false});await c.save();}),/待确认/);assert.ok((await c.status()).flags&2);
});
test('discard followed by no-change save confirms current revision',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();await c.setPointer({numerator:2,denominator:1,scroll:16,snap:true});await c.discard();await c.save();assert.equal(d.saves,0);assert.equal(c.state.revision,c.state.persisted);
});
test('lossless backup retains disabled combo slot, mask, names and signed values',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();await c.custom('cormoran__runtime_combo',null,{setCombo:{index:29,keyPositions:[0,57],behavior:{behaviorId:7,param1:0x70029,param2:0},layerMask:129,enabled:false,timeoutMs:50,requirePriorIdleMs:-1,slowReleaseOverride:2}});
 const b=await c.export();await c.discard();await c.import(b);assert.deepEqual((await c.export()).model,b.model);
 await assert.rejects(c.import({...b,role:2}),/角色不匹配/);await assert.rejects(c.import({...b,model:b.model.slice(0,42)}),/长度/);
});
test('saved model read refuses generation changes between chunks',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();d.mixSaved=true;await assert.rejects(c.custom('zeroshift__v1',null,[1,0]),/读取期间/);
});
test('fixed layers, invalid bytes and malformed model never write',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();await assert.rejects(c.rpc({keymap:{removeLayer:{layerIndex:2}}}),/八层/);
 await assert.rejects(c.import({format:'linus-lism',schema:1,role:1,model:[-1]}),/备份/);assert.equal(d.applyCount,0);
 assert.throws(()=>new LisMModel(new Uint8Array(MODEL_BYTES)),/版本/);
});
test('changed chunks are bounded and exactly reconstruct distant edits',()=>{
 const a=fixture(),b=a.slice();for(let p=0;p<b.length;p+=17)b[p]^=1;const rebuilt=a.slice();for(const c of changedChunks(a,b)){assert.ok(c.data.length<=256);rebuilt.set(c.data,c.offset);}assert.deepEqual(rebuilt,b);
});
test('wrapper exposes only implemented translated custom APIs',async()=>{
 const d=device(),s=await wrapLisMSession(d.session);assert.ok(lismController(s));assert.ok(s.find('zeroshift__v1'));assert.ok(s.find('keeb__hold_tap'));assert.equal(s.find('cormoran__runtime_macro'),undefined);
});

test('delete releases combo slot while disable retains its editable definition',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();
 const combo={index:31,keyPositions:[1,2],behavior:{behaviorId:7,param1:0x70029,param2:0},layerMask:2,enabled:false,timeoutMs:50};
 await c.custom('cormoran__runtime_combo',null,{setCombo:combo});
 let list:any=await c.custom('cormoran__runtime_combo',null,{listCombos:{}});assert.equal(list.value.combos.length,1);assert.equal(list.value.combos[0].enabled,false);
 await c.custom('cormoran__runtime_combo',null,{deleteCombo:{index:31}});list=await c.custom('cormoran__runtime_combo',null,{listCombos:{}});assert.equal(list.value.combos.length,0);
 assert.deepEqual(d.active.slice(O.combos+31*64,O.combos+32*64),new Uint8Array(64));
 await c.custom('cormoran__runtime_combo',null,{setCombo:{...combo,enabled:true}});await c.save();assert.equal(d.saves,1);
});

test('real adapter denies demo files and loads firmware defaults without persisting or touching pairing', async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();
 const initial=await c.export();
 await assert.rejects(c.import({...initial,format:'linus-lism-demo'}),/演示/);
 await c.setPointer({numerator:3,denominator:2,scroll:18,snap:false});await c.save();
 await c.loadDefaults();assert.deepEqual((await c.export()).model,initial.model);assert.equal(d.saves,1);
 await c.discard();assert.equal((await c.pointer()).numerator,3);
});

test('R10 Swap XY persists without changing CPI or other bindings; older backups start clear',async()=>{
 const d=device(),c=new LisMController(d.session);await c.status();
 const prev=d.active.slice(),old=await c.pointer();assert.equal(!!old.swapXY,false);
 await c.setPointer({...old,swapXY:true});await c.save();
 const fresh=new LisMController(d.session);await fresh.status();assert.equal((await fresh.pointer()).swapXY,true);
 const after=d.active.slice();assert.equal(after[O.swapXY],1);after[O.swapXY]=0;assert.deepEqual(after,prev);
 await fresh.setPointer({...old,swapXY:false});assert.deepEqual(d.active,prev);
});

test('R14 reads both saved modules and timing defaults in three packets, without partial edits',async()=>{
  const d=device(),c=new LisMController(d.session);await c.status();
  await c.custom('zeroshift__v1',null,[1,0]);
  await c.custom('zeroshift__v1',null,[1,1]);
  await c.custom('keeb__hold_tap',null,{list:{}});
  await c.custom('keeb__hold_tap',null,{list:{}});
  assert.deepEqual(d.reads.filter(op=>op!==1),[12,12,8]);
  assert.equal(d.reads.filter(op=>op===1).length,42);
  const model=new LisMModel(d.active);
  const snapshot=model.bytes.slice();
  const settings=(await c.custom('keeb__hold_tap',null,{list:{}}) as any).value.holdTaps;
  await c.custom('keeb__hold_tap',null,{set:{name:'layer_tap',params:{...settings[1].current,tappingTermMs:310}}});
  assert.equal(new LisMModel(d.active).i32(O.holdtap+20),310);
  await c.custom('keeb__hold_tap',null,{reset:{name:'layer_tap'}});
  assert.deepEqual(d.active,snapshot);
});
