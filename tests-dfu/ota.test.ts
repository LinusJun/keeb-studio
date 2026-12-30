import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ROLES,signedRelease,fileOf,verifyImage,type Role} from '../src/update/release.ts';
import {targets,verifyOTA,prepareOTA,confirmOTA,installOTA,type Ticket} from '../src/update/ota.ts';
const root='dist/update/',read=(p:string)=>new Uint8Array(readFileSync(root+p));
const release=await signedRelease(readFileSync(root+'firmware/firmware.json','utf8'));
const packet=(r:Role)=>read('ota/'+fileOf(release,r).file.replace('.uf2','.lismota'));
for(const r of ROLES)test('signed OTA & UF2 payload equality · '+r,async()=>{
  const bytes=packet(r),ota=await verifyOTA(bytes,r);
  const raw=await verifyImage(read('firmware/'+fileOf(release,r).file),release,r);
  assert.equal(ota.build,release.build);assert.equal(ota.version,release.version);
  assert.deepEqual(ota.data,raw.data);
  await assert.rejects(verifyOTA(bytes,r==='home'?'work':'home'));
  for(const i of [0,12,20,26,56,64,127,128,bytes.length-1]){
    const damaged=bytes.slice();damaged[i]^=1;await assert.rejects(verifyOTA(damaged,r));
  }
});
test('Home, Work and Standalone route only their own peripherals',()=>{
  assert.deepEqual(targets(1),['home','right','left','joystick','circlepad']);
  assert.deepEqual(targets(2),['work','right','left']);assert.deepEqual(targets(3),['right','left']);
  assert.deepEqual(targets(4),[]);
});
const input=packet('home');
function link(){
  const state={apply:0,abort:0,n:0,failAck:false,low:false,uid:29,version:release.version,supported:true,timeout:false};
  return {state,call:async (q:Uint8Array)=>{
    assert.ok(q.length<=266&&q[0]===1);const rq=new DataView(q.buffer),out=new Uint8Array(16),v=new DataView(out.buffer);
    const op=q[1];
    if(op===6){out.set(input.slice(56,64));out[8]=state.uid;return out;}
    if(!op){out.set([1,state.version,64,(state.supported?1:0)|(state.low?0:2),5,0,0,0,state.uid]);return out;}
    assert.equal(rq.getUint32(2,true),5);
    if(op===1){state.n=0;assert.deepEqual(q.slice(10),input.slice(0,128));}
    if(op===2){
      const off=rq.getUint32(6,true);
      if(state.timeout){state.timeout=false;throw Object.assign(Error('dropped'),{code:-110});}
      assert.equal(off,state.n);assert.deepEqual(q.slice(10),input.slice(128+off,128+off+256));state.n+=256;
    }
    if(op===3)assert.equal(state.n,input.length-128);
    if(op===4)state.apply++;
    if(op===5)state.abort++;
    v.setUint32(0,state.n+(state.failAck?1:0),true);out[4]=5;out[8]=op;out[9]=1;return out;
  }};
}
test('OTA >500 KiB from start to independent boot readback, recoverable lost acknowledgement',async()=>{
  const {state,call}=link();state.timeout=true;
  const p=await prepareOTA(call,'home',input);let t:Ticket|undefined,progress=0;
  await installOTA(call,p,new AbortController().signal,n=>progress=n,x=>{t=x;});
  assert.equal(state.apply,1);assert.equal(progress,input.length-128);assert.ok(t);
  await confirmOTA(call,t);state.uid++;await assert.rejects(confirmOTA(call,t));state.uid--;
  await assert.rejects(confirmOTA(call,{...t,build:'0000000000000000'}));
});
test('OTA capability, power and rollback refusal',async()=>{
  const {state,call}=link();state.low=true;await assert.rejects(prepareOTA(call,'home',input),/40%/);
  state.low=false;state.supported=false;await assert.rejects(prepareOTA(call,'home',input),/Flash/);
  state.supported=true;state.version++;await assert.rejects(prepareOTA(call,'home',input),/降级/);
  assert.equal(state.apply,0);assert.equal(state.n,0);
});
test('OTA cancellation and incorrect offsets never commit',async()=>{
  for(const fail of [true,false]){
    const {state,call}=link(),c=new AbortController();state.failAck=fail;
    const prepared=await prepareOTA(call,'home',input);
    await assert.rejects(installOTA(call,prepared,c.signal,()=>c.abort(),()=>assert.fail()));
    assert.equal(state.apply,0);assert.equal(state.abort,1);
  }
});
test('OTA target changed during staging; refuse commit',async()=>{
  const {state,call}=link(),p=await prepareOTA(call,'home',input);
  state.uid++;await assert.rejects(installOTA(call,p,new AbortController().signal,()=>{},()=>assert.fail()),/更换/);
  assert.equal(state.apply,0);
});

test('USB update targets only the connected receiver and waits on OTA_ID only',async()=>{
  const {waitUsbAccess}=await import('../src/update/ota.ts');
  assert.deepEqual(targets(1,true),['home']);assert.deepEqual(targets(2,true),['work']);
  for(const role of [0,3,4,5,6])assert.deepEqual(targets(role,true),[]);
  const ac=new AbortController();let polls=0;
  const id=await waitUsbAccess(async b=>{
    assert.deepEqual([...b],[2,6,0,0,0,0,0,0,0,0]);
    if(!polls++)throw Object.assign(Error('locked'),{code:-13});
    return new Uint8Array(16).fill(8);
  },'work',ac.signal,()=>{});
  assert.equal(id.id,'0808080808080808');assert.equal(polls,2);
  await assert.rejects(waitUsbAccess(async()=>{throw Error('offline');},'home',ac.signal,()=>assert.fail()),/offline/);
  await assert.rejects(waitUsbAccess(async()=>{throw Object.assign(Error('locked'),{code:-13});},'home',ac.signal,()=>ac.abort()),/abort/i);
  await assert.rejects(waitUsbAccess(async()=>{throw Error('unexpected');},'right',ac.signal,()=>assert.fail()),/直连/);
});
test('a USB update must be verified on a new boot even when reinstalling',async()=>{
  const t={role:'work' as const,id:'0000000000000000',version:25,build:'0000000000000000',usbBoot:916};
  let n=0;const call=async()=>{n++;return new Uint8Array(16);};
  await assert.rejects(confirmOTA(call,t,916),/重启/);
  await assert.rejects(confirmOTA(call,t),/重启/);assert.equal(n,0);
  await confirmOTA(call,t,917);assert.equal(n,1);
  await assert.rejects(confirmOTA(async()=>new Uint8Array(16).fill(4),t,918),/匹配/);
});

test('R28 wired receiver identity needs no keyboard and never retries a stale grant',async()=>{
  const {waitUsbAccess}=await import('../src/update/ota.ts');
  for(const role of ['home','work'] as const){
    let calls=0;
    const ac=new AbortController();
    const id=await waitUsbAccess(async packet=>{
      calls++;assert.equal(packet[0],role==='home'?1:2);assert.equal(packet[1],6);
      return new Uint8Array(16).fill(5);
    },role,ac.signal,()=>assert.fail('unexpected physical unlock'),false);
    assert.equal(id.id,'0505050505050505');assert.equal(calls,1);
    await assert.rejects(waitUsbAccess(async packet=>{
      calls++;assert.equal(packet[1],6);throw Object.assign(Error('no session'),{code:-13});
    },role,ac.signal,()=>assert.fail('R28 must not prompt for keys'),false),/授权已失效/);
    assert.equal(calls,2);
  }
});
