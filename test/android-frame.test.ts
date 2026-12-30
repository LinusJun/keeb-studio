import assert from 'node:assert/strict';
import test from 'node:test';
import {AndroidFrames,AndroidUsbReplies} from '../src/lib/android-frame.ts';
import {get_encoder} from '../node_modules/@zmkfirmware/zmk-studio-ts-client/lib/framing.js';

test('Android submits one complete Studio write per request, preserving every byte including escaped markers',()=>{
  const join=new AndroidFrames();
  for(const length of [12,33,256,301,2048]){
    const parts:Uint8Array[]=[],wire:Uint8Array[]=[];
    const data=Uint8Array.from({length},(_,i)=>i%7===0?0xad:i%256);
    get_encoder().transform(data,{enqueue:(b:Uint8Array)=>parts.push(b)});
    assert.ok(parts.length>2);
    for(const bytes of parts)wire.push(...join.push(bytes));
    assert.equal(wire.length,1);
    assert.deepEqual(wire[0],Uint8Array.from(parts.flatMap(b=>Array.from(b))));
  }
});
test('Android framing handles a split escape, consecutive frames, empty chunks and bounded errors',()=>{
  const j=new AndroidFrames();
  assert.deepEqual([...j.push(Uint8Array.of(171,172))],[]);
  assert.deepEqual([...j.push(new Uint8Array())],[]);
  assert.deepEqual([...j.push(Uint8Array.of(173,173,171,3,173))],[Uint8Array.of(171,172,173,173),Uint8Array.of(171,3,173)]);
  assert.throws(()=>[...new AndroidFrames().push(Uint8Array.of(12))]);
  assert.throws(()=>[...new AndroidFrames().push(Uint8Array.of(171,171))]);
  const b=new Uint8Array(16385);b[0]=171;
  assert.throws(()=>[...new AndroidFrames().push(b)]);
});

const pack=(payload:number[])=>Uint8Array.from([171,...payload.flatMap(b=>[171,172,173].includes(b)?[172,b]:[b]),173]);
test('Android USB keeps byte-exact protobuf envelopes including all escapes across every split point',()=>{
  for(const tag of [10,18]){
    const body=Array.from({length:305},(_,i)=>i%9===0?0xab+(i%5):i&255);
    const message=[tag,177,2,...body],wire=pack(message);
    for(let n=0;n<=wire.length;n++){
      const join=new AndroidUsbReplies();
      const accept=(v:Uint8Array)=>{assert.deepEqual([...v],message);return true;};
      const frames=[...join.push(wire.slice(0,n),accept),...join.push(wire.slice(n),accept)];
      assert.deepEqual(frames,[wire]);
    }
  }
});
test('USB drops stray bytes and corrupt messages instead of tearing down a following frame',()=>{
  const first=pack([10,2,8,40]),second=pack([18,2,10,0]);
  const accept=(v:Uint8Array)=>{if(v[2]===88)throw Error('malformed message');return v[2]!==31;};
  for(const invalid of [[4,121,173],[171,10],[171,172,9,173],[171,10,4,1,2,173],
    [...pack([10,1,88])],[...pack([10,1,31])],[...pack([10,128,128,1])],
    [...pack([50,2,8,4])],[171,...Array(20000).fill(3),173]]){
    const join=new AndroidUsbReplies();
    const data=Uint8Array.from([...invalid,...first,...second]);
    assert.deepEqual([...join.push(data,accept)],[first,second]);
  }
  const join=new AndroidUsbReplies();
  assert.deepEqual([...join.push(Uint8Array.of(171,10,4,172),accept)],[]);
  join.reset();
  assert.deepEqual([...join.push(second,accept)],[second]);
});
