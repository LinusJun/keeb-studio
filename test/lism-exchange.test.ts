import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {exchange,previewExchange} from '../src/lib/lism-exchange.ts';
import {LisMModel as M,offsets as O} from '../src/lib/lism-model.ts';
for(const role of ['home','work','right']){
  const image=()=>new M(new Uint8Array(readFileSync(new URL('./fixtures/r26/'+role+'-model.bin',import.meta.url))));
  test(role+' | 8 × 42 exchange never touches private positions or mode and unlock controls',()=>{
    const m=image(),x=exchange(m);
    assert.deepEqual(x.layers.map(l=>l.bindings.length),Array(8).fill(42));
    assert.deepEqual(x.layers[0].bindings[0],{type:'key',usage:20,usagePage:'keyboard'});
    const a=previewExchange(m,JSON.parse(JSON.stringify(x)));assert.equal(a.count,0);assert.deepEqual(a.next.bytes,m.bytes);
    x.layers[0].bindings[0]={type:'key',usage:4};
    x.layers[0].bindings[30]={type:'none'};x.layers[4].bindings[36]={type:'none'};
    const b=previewExchange(m,x);assert.equal(b.count,1);
    assert.equal(b.next.binding(M.position(0,0)).param1,0x70004);
    assert.deepEqual(b.next.bytes.slice(O.bindings+12),m.bytes.slice(O.bindings+12));
    assert.equal(m.binding(M.position(0,0)).param1,0x70014);
  });
  test(role+' | rejects incompatible key layout, malformed modifiers, and invalid layer references',()=>{
    const m=image(),x=exchange(m);
    assert.throws(()=>previewExchange(m,{...x,keyboard:'lism-pro'}));
    assert.throws(()=>previewExchange(m,{...x,layers:x.layers.slice(1)}));
    x.layers[1].bindings[0]={type:'lt',layer:9,usage:4};assert.throws(()=>previewExchange(m,x));
    x.layers[1].bindings[0]={type:'key',usage:4,mods:['bad'] as any};assert.throws(()=>previewExchange(m,x));
    x.layers[1].bindings[0]={type:'raw',zmk:'&bootloader'};assert.equal(previewExchange(m,x).count,0);
    x.layers[1].bindings.pop();assert.throws(()=>previewExchange(m,x));
  });
}

test('A sole toggle entrance stays reachable under either firmware alias and a custom target layer',()=>{
  for(const name of ['toggle_layer','tog'])for(const target of [1,4]){
    const m=new M(new Uint8Array(readFileSync(new URL('./fixtures/r26/work-model.bin',import.meta.url))));
    for(let pos=0;pos<42;pos++)m.setBinding(M.position(0,pos),{name:'none',param1:0,param2:0});
    m.setBinding(M.position(0,0),{name,param1:target,param2:0});
    const x=exchange(m);x.layers[0].bindings[0]={type:'key',usage:20};
    const a=previewExchange(m,x);assert.equal(a.count,0);assert.deepEqual(a.next.bytes,m.bytes);
  }
});
