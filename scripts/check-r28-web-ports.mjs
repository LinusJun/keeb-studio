import {initialOptions,encodeOptions} from '../src/lib/device-options.ts';
/** Loopback only. Emulate desktop Web Bluetooth and Web Serial with real Studio wire codecs and the model
 * exported by the selected ELF, without touching a real device or pairing. */
import {send,wait,click,ws,assert,writeFile,evaluate,textButton} from './lism-cdp.mjs';
import {registerHooks} from 'node:module';
import pb from 'protobufjs/minimal.js';
import {readFile} from 'node:fs/promises';
import {LisMModel,offsets as O} from '../src/lib/lism-model.ts';
import board from '../src/keyboards/lism/keyboard.json' with {type:'json'};
globalThis.__codec=pb;
const hook=registerHooks({resolve(s,c,next){
  if(s==='protobufjs/minimal')return {url:'data:text/javascript,export const {Reader,Writer,util}=globalThis.__codec',shortCircuit:true};
  return next(s.startsWith('./')&&!s.endsWith('.js')?s+'.js':s,c);
}});
const {Request,Response}=await import('../node_modules/@zmkfirmware/zmk-studio-ts-client/lib/studio.js');
hook.deregister();
// The R28 factory export matches all three R26 configuration fixtures.
const dir=process.env.LISM_AUDIT || 'test/fixtures/r26';
const owner=process.env.LISM_OWNER||'home';
const role={home:1,work:2,right:3}[owner];
assert.ok(role);
const raw=await readFile(dir+'/'+owner+'-model.bin'),chunks=Math.ceil(raw.length/256), model=new LisMModel(new Uint8Array(raw)),names=model.names();
const layers=Array.from({length:8},(_,id)=>({id,name:model.text(O.layers+24*id,24),
 bindings:Array.from({length:58},(_,p)=>{const b=model.binding(LisMModel.position(id,p));return {...b,behaviorId:names.indexOf(b.name)+1};})}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let unlocked=false,begin=0,reads=0,writes=0;
const session=0,ops={},errs=[];
const frame=data=>Buffer.from([171,...Array.from(data).flatMap(b=>[171,172,173].includes(b)?[172,b]:[b]),173]);
async function reply(obj){await evaluate('window.lismMockReply('+JSON.stringify(obj)+')');}
async function emit(obj,sid=session){
  const b=frame(Response.encode(Response.create(obj)).finish());
  for(let i=0;i<b.length;i+=4096)await reply({session:sid,event:'data',data:b.subarray(i,i+4096).toString('base64')});
}
async function notifyLock(state){unlocked=state;await emit({notification:{core:{lockStateChanged:+state}}});}
async function handle({method,args}){
  assert.equal(method,'write');assert.equal(args.session,session);
  const sid=session,wire=Buffer.from(args.data,'base64'),buf=[];
  assert.equal(wire[0],171);assert.equal(wire.at(-1),173);
  for(let i=1;i<wire.length-1;i++)buf.push(wire[i]===172?wire[++i]:wire[i]);
  const req=Request.decode(Uint8Array.from(buf)),out={requestId:req.requestId};
  writes++;
  if(req.core?.getDeviceInfo){await sleep(10);out.core={getDeviceInfo:{name:'LisM'}};}
  else if(req.core?.getLockState){out.core={getLockState:+unlocked};}
  else if(req.custom?.listCustomSubsystems)out.custom={listCustomSubsystems:{subsystems:[{index:1,identifier:'linus__lism_v1'}]}};
  else if(req.custom?.call){
    const input=Buffer.from(req.custom.call.payload),op=input[0],offset=input.readUInt32LE(12);
    ops[op]=(ops[op]||0)+1;
    let data=Buffer.alloc(0);
    if(op===10){assert.equal(offset,0);begin++;unlocked=false;}
    if(op!==10 && op!==0)assert.ok(unlocked,'requested configuration while locked');
    if([1,8,12].includes(op))data=raw.subarray(offset,offset+256);
    if(op===11)data=Buffer.concat(names.slice(offset,offset+7).map((n,i)=>{const b=Buffer.alloc(36);b.writeUInt32LE(offset+i+1);b.write(n,4);return b;}));
    if(op===28){data=Buffer.alloc(52);data.writeUInt32LE(1);data.set(encodeOptions(initialOptions()),4);}
    if(op===30)data=Buffer.from([1,0,2,8,201,198,127,127,127,0,0,0,0,0,0,0]);
    if(op===31)data=Buffer.from([0]);
    if(op===15){data=Buffer.alloc(184);data[9]=28;data[10]=72;}
    if(op===13)data=Buffer.alloc(16);
    if(op===23)data=Buffer.from('01040c3000000000','hex');
    if(op===21)data=Buffer.from([1,1,1,0]);
    if(op===19)data=Buffer.from([1,3,1,0]);
    if(op===17)data=Buffer.from('0103fa00dc85dc85','hex');
    assert.ok([0,1,8,10,11,12,13,15,17,19,21,23,28,30,31].includes(op));
    const header=Buffer.alloc(32);[0,1,1,1,0,1,role,raw.length].forEach((n,i)=>header.writeUInt32LE(n,4*i));
    out.custom={call:{subsystemIndex:1,payload:Buffer.concat([header,data])}};
  }
  else if(req.keymap?.getKeymap){reads++;
    out.keymap={getKeymap:{layers,availableLayers:0,maxLayerNameLength:23}};}
  else if(req.keymap?.getPhysicalLayouts)out.keymap={getPhysicalLayouts:{activeLayoutIndex:0,layouts:[{name:'LisM',keys:board.layout}]}};
  else if(req.behaviors?.listAllBehaviors)out.behaviors={listAllBehaviors:{behaviors:names.map((_,i)=>i+1)}};
  else if(req.behaviors?.getBehaviorDetails){const i=req.behaviors.getBehaviorDetails.behaviorId;out.behaviors={getBehaviorDetails:{id:i,displayName:names[i-1]}};}
  else throw Error('unexpected '+JSON.stringify(req).slice(0,160));
  await emit({requestResponse:out},sid);
}
const old=ws.onmessage;
ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.method==='Runtime.bindingCalled'&&m.params.name==='writeStudio')void handle(JSON.parse(m.params.payload)).catch(e=>{errs.push(e);console.error(String(e).slice(0,160));});else old(event);};
function macFixture(){
  // Only the test-site echo socket is allowed. A real GATT adapter is never opened.
  if(location.origin!=='http://localhost:4186')return;
  const Native=window.WebSocket;
  let active;
  window.WebSocket=class extends EventTarget{
    constructor(url,token){
      super();
      if(url!=='ws://localhost:4186/_lism/ble')throw Error('unexpected endpoint');
      this.socket=new Native(url,token);
      this.socket.binaryType='arraybuffer';
      this.socket.onmessage=e=>{
        if(e.data instanceof ArrayBuffer){
          const data=btoa(String.fromCharCode(...new Uint8Array(e.data)));
          window.writeStudio(JSON.stringify({method:'write',args:{session:0,data}}));
        }else this.onmessage?.(e);
      };
      this.socket.onerror=e=>this.onerror?.(e);
      this.socket.onclose=e=>{this.onclose?.(e);this.dispatchEvent(new Event('close'));};
      active=this;
    }
    send(data){this.socket.send(data);}
    close(){this.socket.close();}
  };
  window.lismMockReply=({data})=>{
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    for(let i=0;i<bytes.length;i+=62)active.onmessage({data:bytes.slice(i,i+62).buffer});
  };
}
function setup(){
  const calls=window.calls=[],line=window.line=[];
  let incoming=[],escaped=false,usbInput,notify;
  const send=bytes=>{
    for(const x of bytes){
      incoming.push(x);
      if(escaped){escaped=false;continue;}
      if(x===172)escaped=true;
      if(x===173){
        window.writeStudio(JSON.stringify({method:'write',args:{session:0,data:btoa(String.fromCharCode(...incoming))}}));
        incoming=[];
      }
    }
  };
  window.lismMockReply=({data})=>{
    const b=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    if(usbInput)return usbInput.enqueue(b);
    for(let i=0;i<b.length;i+=62){
      notify.value=new DataView(b.slice(i,i+62).buffer);
      notify.dispatchEvent(new Event('characteristicvaluechanged'));
    }
  };
  const d=Object.assign(new EventTarget(),{name:'LisM Home',id:'mock-home'});
  const uuid='00000000-0196-6107-c967-c5cfb1c2482a';
  d.gatt={connected:false,async connect(){this.connected=true;calls.push('connect');},
    async getPrimaryService(id){
      if(id!==uuid)throw Error('wrong service');
      if(window.noService)throw new DOMException('unavailable','NotFoundError');
      return {async getCharacteristic(id){
        if(id!==uuid.replace('00000000','00000001'))throw Error('wrong characteristic');
        return Object.assign(new EventTarget(),{properties:{writeWithoutResponse:false},
         async writeValueWithResponse(bytes){if(bytes.length>20)throw Error('MTU');send(bytes);},
         async startNotifications(){notify=this;}});
      }};
    },
    disconnect(){this.connected=false;calls.push('disconnect');d.dispatchEvent(new Event('gattserverdisconnected'));}
  };
  Object.defineProperty(navigator,'bluetooth',{configurable:true,value:{
    async getDevices(){return [d,{name:'Other',id:'ignored'}];},
    async requestDevice(options){
      calls.push({options,active:navigator.userActivation.isActive});
      if(window.cancelChooser)throw new DOMException('cancelled','NotFoundError');
      return d;
    }
  }});
  Object.defineProperty(navigator,'serial',{configurable:true,value:{
    async requestPort(options){
      calls.push({options,active:navigator.userActivation.isActive});
      return {async open({baudRate}){
        line.push(baudRate);
        this.readable=new ReadableStream({start(c){usbInput=c;}});
        this.writable=new WritableStream({write:send});
      },async setSignals({dataTerminalReady}){line.push(dataTerminalReady);},
        async close(){
          if(this.readable.locked||this.writable.locked)throw Error('Stream still locked');
          line.push('close');usbInput=undefined;
        }};
    }
  }});
}
const title=textButton,phase=name=>'document.querySelector(\'[data-studio-phase="'+name+'"]\')';
const base='http://127.0.0.1:4176/lism',normal=title('通过 BLE 连接'),usb=title('通过 USB 连接');
const help='[...document.querySelectorAll("summary")].find(x=>x.textContent.includes("蓝牙列表"))';
async function openHelp(){
  await click(help);await wait(title('连接 LisM Home'));
  assert.equal(await evaluate('document.body.innerText.includes("连接 Other")'),false);
}
try{
 await send('Runtime.enable');await send('Page.enable');
 await send('Runtime.addBinding',{name:'writeStudio'});
 await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+setup+')()'});
 await send('Emulation.setDeviceMetricsOverride',{width:1120,height:910,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:base});await wait('location.href==="'+base+'" && window.calls && '+normal);
 assert.ok(await evaluate('document.body.innerText.includes("cu.usbmodem3106")'));
 await evaluate('window.cancelChooser=true');await click(normal);await wait(normal);
 assert.equal(await evaluate('calls[0].active && calls[0].options.filters.every(f=>f.services && !f.namePrefix)'),true);
 assert.equal(await evaluate('document.querySelector("[role=alert]")===null'),true);
 await openHelp();await click(title('按名称和服务查找 LisM'));await wait(normal);
 assert.equal(await evaluate('calls[1].active && calls[1].options.filters.every(f=>f.namePrefix&&f.services)'),true);
 await openHelp();await evaluate('window.cancelChooser=false;window.noService=true');
 await click(title('显示全部 BLE 设备'));await wait('document.body.innerText.includes("未提供 Studio 配置服务")');
 assert.equal(await evaluate('calls[2].active && calls[2].options.acceptAllDevices===true && !calls[2].options.filters'),true);
 assert.equal(writes,0);
 await evaluate('window.noService=false');await openHelp();
 await click(title('连接 LisM Home'));await wait(phase('locked'));assert.equal(begin,1);assert.equal(reads,0);
 assert.equal(await evaluate('calls.filter(x=>x.options).length'),3);
 await click(title('断开配置连接'));await wait(normal);
 await click(usb);await wait(phase('locked'));
 assert.deepEqual(await evaluate('line'),[230400,true]);
 assert.equal(await evaluate('calls.find(x=>x.options?.filters?.[0].usbVendorId===7504)?.active'),true);
 assert.equal(begin,2);assert.equal(reads,0);
 await click(title('断开配置连接'));await wait(normal);
 await wait('line.at(-1)==="close"');
 assert.deepEqual(await evaluate('line'),[230400,true,false,'close']);
 await openHelp();await sleep(100);
 if(process.env.LISM_SCREENSHOT)await writeFile(process.env.LISM_SCREENSHOT,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await click(title('按名称和服务查找 LisM'));await wait(phase('locked'));assert.equal(begin,3);assert.equal(reads,0);
 await notifyLock(true);
 await wait('!document.querySelector("[role=dialog]") && document.body.innerText.includes("Game")');
 await wait('!document.querySelector("progress")');await sleep(400);
 assert.equal(reads,1);assert.equal(errs.length,0);assert.ok(ops[1]>=chunks);
 assert.ok(![2,3,4,5,6,7,9,14,16].some(n=>ops[n]));
 await evaluate('location.reload()');await wait('window.calls && calls.length===0 && '+usb);
 await click(usb);await wait(phase('locked'));assert.equal(begin,4);
 const before=ops[1];await notifyLock(true);
 await wait('!document.querySelector("[role=dialog]") && document.body.innerText.includes("Game")');
 await wait('!document.querySelector("progress")');await sleep(400);
 assert.equal(reads,2);assert.equal(errs.length,0);assert.ok(ops[1]-before>=chunks);
 const native=title('Mac 蓝牙直连');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+macFixture+')()'});
 await send('Page.navigate',{url:'http://localhost:4186/lism'});
 await wait('location.origin==="http://localhost:4186" && '+native);
 await click(native);await wait(title('取消连接'));await click(title('取消连接'));
 await wait(native);await sleep(620);assert.equal(begin,4);
 await click(native);await wait(phase('locked'));assert.equal(begin,5);
 await click(title('断开配置连接'));await wait(native);
 await click(native);await wait(phase('locked'));assert.equal(begin,6);
 const prior=ops[1];
 await notifyLock(true);await wait('!document.querySelector("[role=dialog]") && document.body.innerText.includes("Game")');
 await wait('!document.querySelector("progress")');await sleep(400);
 assert.equal(reads,3);assert.ok(ops[1]-prior>=chunks);assert.equal(errs.length,0);
 await send('Page.navigate',{url:'about:blank'});await wait('location.href==="about:blank"');
 console.log('PASS',owner,'desktop Web Bluetooth name, all, known, missing-service, cancellation, USB filters, DTR/close, physical unlock, eight-layer model',ops[1],'chunks over BLE + USB + Mac local socket (cancel, reopen, unlock)');
} catch(e){
 console.error((await evaluate('document.body.innerText.slice(-620)')).replaceAll('\\n',' '));
 console.error(await evaluate('[calls,line]'));throw e;
} finally {ws.close();}
