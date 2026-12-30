import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ROLES,fileOf,signedRelease,verifyImage,parseInfo,checkTarget,checkDevice,
  imageTag,decodeImage,validateManifest,fetchBounded,START,LIMIT,type Role} from '../src/update/release.ts';
import {crc16,serialDfu,initPacket} from '../src/update/serial-dfu.ts';
import {openForUpdate,UpdateSession,chooseBoot,APP_FILTERS,BOOT_FILTERS} from '../src/update/ports.ts';
const raw=(file:string)=>Uint8Array.from(readFileSync(new URL('../dist/update/firmware/'+file,import.meta.url)));
const catalog=new TextDecoder().decode(raw('firmware.json')),rel=await signedRelease(catalog);
const get=(r:Role)=>raw(fileOf(rel,r).file);
const info=(role:Role='home',state='ready',id='123456780000abcd',nonce='abd00001')=>
  'zfu1 info product=linus-lism;side='+role+';version='+rel.version+';compat=1;bootloader=adafruit-nrf52;fwid=0123;id='+id+';image='+imageTag(role,rel)+';state='+state+';nonce='+nonce;
const dev=parseInfo(info());
test('signed release, no settings reset, signed notes cannot be substituted',async()=>{
  assert.equal(rel.files.length,6);
  assert.deepEqual(rel.files.map(f=>f.role),ROLES);
  await assert.rejects(signedRelease(catalog.replace('linus-lism','linus-bad')),/签名/);
  assert.throws(()=>validateManifest({...rel,files:rel.files.slice(1)}));
  for(const file of ['../../bad.uf2','https://example.org/evil.uf2','settings_reset.uf2']){
    assert.throws(()=>validateManifest({...rel,files:[{...rel.files[0],file},...rel.files.slice(1)]}));
  }
  await assert.rejects(fetchBounded(new URL('https://localhost/'),'/bad',12),/路径/);
});
for(const role of ROLES)test(role+' → matching UF2 SHA, vectors, application only and role-specific marker',async()=>{
  const bytes=get(role), image=await verifyImage(bytes,rel,role);
  assert.equal(image.start,START);
  assert.ok(image.data.length+START<=LIMIT);
  const other=role==='home'?'work':'home';
  const fake={...rel,files:rel.files.map(f=>f.role===other?{...f,size:bytes.length}:f)};
  assert.throws(()=>decodeImage(bytes,fake,other),/标识/);
  bytes[45]^=1;
  await assert.rejects(verifyImage(bytes,rel,role),/SHA-256/);
  await assert.rejects(verifyImage(bytes.subarray(0,bytes.length-512),rel,role),/大小/);
});
test('UF2 gap, duplicate, app limit, wrong family, bad SP and reset vector',()=>{
  for(const [offset,v] of [[512+20,0],[12,LIMIT],[12,START+256],[28,1],[32,0x20040008],[36,0x27002],[508,1234]]){
    const bytes=get('left');new DataView(bytes.buffer).setUint32(offset,v,true);
    assert.throws(()=>decodeImage(bytes,rel,'left'));
  }
});
test('identity, SoftDevice, same version fork and downgrade blocked, newer signed target accepted',()=>{
  for(const line of [info()+';side=work',info().replace('0123','00B7'),info().replace('side=home','side=right'),info().replace('linus-lism','lism'),info().slice(0,-2)]){
    assert.throws(()=>parseInfo(line));
  }
  assert.throws(()=>checkTarget({...dev,version:dev.version+1},rel));
  assert.throws(()=>checkTarget({...dev,build:'0123456789abcdef'},rel));
  const old={...dev,version:dev.version-1};assert.equal(checkTarget(old,rel).role,'home');
  assert.throws(()=>checkDevice(old,old,rel));assert.throws(()=>checkDevice(old,{...dev,id:'FFFFFFFFFFFFFFFF'},rel));
  assert.throws(()=>checkDevice(dev,{...dev,role:'work'},rel));checkDevice(old,dev,rel);
});
function port(boot=false,index=0){return {getInfo:()=>boot?BOOT_FILTERS[index]:APP_FILTERS[0]} as SerialPort;}
test('two Bootloaders, a preexisting Bootloader, a different granted handle or wrong USB class stop update',()=>{
  const a=port(true),b=port(true,1),p=port();
  assert.throws(()=>chooseBoot([a],[a],a));assert.throws(()=>chooseBoot([],[a,b],b));
  assert.throws(()=>chooseBoot([],[a],b));assert.throws(()=>chooseBoot([],[p],p));
  assert.equal(chooseBoot([p],[a],a),a);assert.equal(chooseBoot([p],[]),undefined);
});
const ack=(s:number)=>Uint8Array.of(192,s<<3,0,0,(-(s<<3))&255,192);
function frame(encoded:Uint8Array){
  assert.equal(encoded[0],192);assert.equal(encoded.at(-1),192);const buf=[];
  for(let i=1;i<encoded.length-1;i++){
    let v=encoded[i];assert.notEqual(v,192);
    if(v===219){v=encoded[++i];assert.ok(v===220||v===221);v=v===220?192:219;}buf.push(v);
  }
  const bytes=new Uint8Array(buf),dv=new DataView(bytes.buffer);
  assert.equal((buf[0]+buf[1]+buf[2]+buf[3])&255,0);
  assert.equal(bytes.length-6,dv.getUint16(1,true)>>4);
  assert.equal(crc16(bytes.subarray(0,-2)),dv.getUint16(bytes.length-2,true));
  return {next:((buf[0]&7)+1)&7,type:dv.getUint32(4,true),body:bytes.slice(8,-2)};
}
test('Nordic serial transport, image CRC and all bytes recovered after a dropped packet with split ACKs',async()=>{
  const img=decodeImage(get('work'),rel,'work'),rx=new Uint8Array(img.data.length);
  assert.equal(crc16(new TextEncoder().encode('123456789')),0x29b1);
  const init=new DataView(initPacket(img).buffer);
  assert.equal(init.getUint16(10,true),0x123);assert.equal(init.getUint16(12,true),crc16(img.data));
  let offset=0,i=0,stopped=false,last:Uint8Array|undefined;
  const chunks:Uint8Array[]=[];
  const phases=new Set<string>();
  await serialDfu({async write(bytes){
    const f=frame(bytes);
    if(i++===4){last=bytes.slice();return;}
    if(last){assert.deepEqual(bytes,last);last=undefined;}
    if(f.type===3){const dv=new DataView(f.body.buffer);assert.equal(dv.getUint32(0,true),4);assert.equal(dv.getUint32(4,true),0);assert.equal(dv.getUint32(8,true),0);assert.equal(dv.getUint32(12,true),img.data.length);}
    else if(f.type===1)assert.deepEqual(f.body.slice(0,-2),initPacket(img));
    else if(f.type===4){rx.set(f.body,offset);offset+=f.body.length;}
    else if(f.type===5)stopped=true;
    else assert.fail('unknown packet');
    const a=ack(f.next);chunks.push(a.slice(0,2),a.slice(2));
  },async read(){return chunks.shift()??null;}},img,p=>phases.add(p.phase),async()=>{});
  assert.ok(stopped);assert.deepEqual(rx,img.data);assert.deepEqual([...phases],['erase','write','done']);
});
test('malformed ACK cannot claim success, bounded retries, transport disconnect propagated',async()=>{
  const img={start:START,data:new Uint8Array(512)};
  let writes=0,chunk:Uint8Array|undefined;
  await assert.rejects(serialDfu({async write(bytes){writes++;chunk=ack(frame(bytes).next);chunk[4]^=1;},async read(){
    const r=chunk;chunk=undefined;return r??null;
  }},img,undefined,async()=>{}),/未确认/);
  assert.equal(writes,4);
  await assert.rejects(serialDfu({async write(){throw Error('disconnected');},async read(){return null;}},img),/disconnected/);
});
function simulate(status='ready',disconnect=true){
  const a=port(),b=port(true);let ports=[a],clock=0,boots=0;
  const serial={getPorts:async()=>ports} as Serial;
  Object.assign(a,{async open(){
    let out:ReadableStreamDefaultController;
    this.readable=new ReadableStream({start(c){out=c;}});
    this.writable=new WritableStream({write(data){
      const text=new TextDecoder().decode(data);
      if(text==='zfu1 info\n')out.enqueue(new TextEncoder().encode(info('home',status,dev.id,'feed9876')+'\n'));
      else{assert.equal(text,'zfu1 boot feed9876\n');boots++;out.enqueue(new TextEncoder().encode('zfu1 ok\n'));if(disconnect)ports=[b];}
    }});
  },async setSignals(){},async close(){}});
  return {s:new UpdateSession(dev,rel,a,serial,()=>clock+=3350),a,b,advance:()=>{clock+=91000;},boots:()=>boots};
}
test('fresh challenge, no reinstall without consent, busy/dirty/locked blocked before reboot',async()=>{
  for(const state of ['busy','dirty','locked','ready']){
    const {s,boots}=simulate(state);
    await assert.rejects(s.start(get('home'),state!=='ready'));assert.equal(boots(),0);
    assert.equal(s.stage,'failed');await assert.rejects(s.start(get('home'),true));
  }
});
test('port removal timeout and expired boot authorization cannot write',async()=>{
  const one=simulate('ready',false);await assert.rejects(one.s.start(get('home'),true),/原串口/);
  const {s,advance,boots,b}=simulate();await s.start(get('home'),true);assert.equal(boots(),1);
  assert.equal(s.stage,'boot');assert.equal(await s.findBoot(),b);advance();
  await assert.rejects(s.findBoot());await assert.rejects(s.write(b,()=>{}));await assert.rejects(s.verify(b));
});
test('late port open is closed exactly once, no overlapping attempt on the same handle',async()=>{
  let resolve!:()=>void,opens=0,closes=0;
  const p=Object.assign(port(),{open(){opens++;return new Promise<void>(r=>{resolve=r;});},async close(){closes++;}});
  await assert.rejects(openForUpdate(p,6),/超时/);
  await assert.rejects(openForUpdate(p,5),/上次/);
  resolve();await new Promise(r=>setTimeout(r,2));
  assert.equal(opens,1);assert.equal(closes,1);
});
test('resync first seq then ACK loss after write, retransmission is identical and device accepts payload once',async()=>{
  const image={start:START,data:Uint8Array.from({length:2048},(_,i)=>i%251)};
  let expected=6,accepted=0,received=0,dropped=false,dup=0,resync=0;
  let answer:Uint8Array|null=null,last:Uint8Array|undefined;
  await serialDfu({async write(bytes){
    const f=frame(bytes),seq=(f.next+7)&7;
    if(seq!==expected){
      if(!accepted){assert.equal(seq,1);resync++;}
      else {dup++;assert.deepEqual(bytes,last);}
    }else{
      last=bytes.slice();expected=f.next;accepted++;
      if(f.type===4){
        received+=f.body.length;
        if(!dropped){dropped=true;answer=null;return;}
      }
    }
    answer=ack(expected);
  },async read(){const a=answer;answer=null;return a;}},image,undefined,async()=>{});
  assert.deepEqual([resync,dup,received,accepted],[1,1,image.data.length,7]);
});
test('forward upgrade: older application, matching role, new build on reboot, no reinstall consent',async()=>{
  // A tiny synthetic, unsigned future fixture exists only in test memory.
  // Production verifies the real R9 signed manifest above and never accepts fixtures.
  const next=structuredClone(rel);next.version++;next.build='abcd01234567e998';
  const bytes=get('joystick').slice(0,512);
  const view=new DataView(bytes.buffer);view.setUint32(24,1,true);view.setUint32(36,START+9,true);
  bytes.fill(0,40,288);bytes.set(new TextEncoder().encode(imageTag('joystick',next)),52);
  for(const f of next.files)f.file=f.role+'-r'+next.version+'-'+next.build+'.uf2';
  const f=fileOf(next,'joystick');f.size=bytes.length;
  f.sha256=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  validateManifest(next);
  const a=port(),b=port(true);let ports=[a],flashed=false,accepted=0;
  for(const p of [a,b])Object.assign(p,{async open(){
    let sink:ReadableStreamDefaultController;
    this.readable=new ReadableStream({start(c){sink=c;}});
    this.writable=new WritableStream({write(data){
      if(p===b){
        const h=frame(data);accepted++;sink.enqueue(ack(h.next));
        if(h.type===5){ports=[a];flashed=true;}
      }else{
        const cmd=new TextDecoder().decode(data);
        if(cmd==='zfu1 info\n'){
          let line=info('joystick');
          if(flashed)line=line.replace(imageTag('joystick',rel),imageTag('joystick',next))
            .replace('version='+rel.version+';','version='+next.version+';');
          sink.enqueue(new TextEncoder().encode(line+'\r\n'));
        }else{
          assert.equal(cmd,'zfu1 boot abd00001\n');ports=[b];
          sink.enqueue(new TextEncoder().encode('zfu1 ok\r\n'));
        }
      }
    }});
  },async setSignals(){},async close(){}});
  const s=new UpdateSession(parseInfo(info('joystick')),next,a,{getPorts:async()=>ports} as Serial);
  await s.start(bytes);assert.equal(await s.findBoot(),b);
  await s.write(b,()=>{});assert.equal(s.stage,'verify');assert.equal(accepted,4);
  assert.equal((await s.reconnect())?.version,next.version);
  assert.equal(s.stage,'done');await assert.rejects(s.write(b,()=>{}));
});
