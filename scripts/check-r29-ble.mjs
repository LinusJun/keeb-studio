import {initialOptions,encodeOptions} from '../src/lib/device-options.ts';
/** Loopback only. Emulate Android GATT with real Studio wire codecs and the model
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
// The R29 factory export matches all three R26 configuration fixtures.
const dir=process.env.LISM_AUDIT || 'test/fixtures/r26';
const owner=process.env.LISM_OWNER||'work';
const role={home:1,work:2,right:3}[owner];
assert.ok(role);
const raw=await readFile(dir+'/'+owner+'-model.bin'),chunks=Math.ceil(raw.length/256), model=new LisMModel(new Uint8Array(raw)),names=model.names();
const layers=Array.from({length:8},(_,id)=>({id,name:model.text(O.layers+24*id,24),
 bindings:Array.from({length:58},(_,p)=>{const b=model.binding(LisMModel.position(id,p));return {...b,behaviorId:names.indexOf(b.name)+1};})}));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let unlocked=false,begin=0,session=0,connects=0,reads=0,lockReads=0,writes=0,lag=false,delayLock=false,badMap=false;
import rolls from '../test/fixtures/ball-19mm-hood-v2.json' with {type:'json'};
let motionWord=0,motionID=0,series=[],cursor=0;
let flags=1,palette=1;const ops={},errs=[];
const frame=data=>Buffer.from([171,...Array.from(data).flatMap(b=>[171,172,173].includes(b)?[172,b]:[b]),173]);
async function reply(obj){await evaluate('window.lismNativeReply('+JSON.stringify(obj)+')');}
async function emit(obj,sid=session){
  const b=frame(Response.encode(Response.create(obj)).finish());
  for(let i=0;i<b.length;i+=4096)await reply({session:sid,event:'data',data:b.subarray(i,i+4096).toString('base64')});
}
async function notifyLock(state){unlocked=state;await emit({notification:{core:{lockStateChanged:+state}}});}
async function handle({id,method,args}){
  const done=value=>reply({id,ok:true,value});
  if(method==='select')return done({name:'LisM',address:'02:00:00:00:00:01'});
  if(method==='connect'){session++;connects++;unlocked=false;await sleep(360);return done({session,name:'LisM'});}
  if(method==='disconnect'||method==='cancel')return done(true);
  assert.equal(method,'write');assert.equal(args.session,session);
  const sid=session,wire=Buffer.from(args.data,'base64'),buf=[];
  assert.equal(wire[0],171);assert.equal(wire.at(-1),173);
  for(let i=1;i<wire.length-1;i++)buf.push(wire[i]===172?wire[++i]:wire[i]);
  const req=Request.decode(Uint8Array.from(buf)),out={requestId:req.requestId};
  await done(true);writes++;
  if(req.core?.getDeviceInfo){await sleep(260);out.core={getDeviceInfo:{name:'LisM'}};}
  else if(req.core?.getLockState){lockReads++;out.core={getLockState:+unlocked};if(delayLock){delayLock=false;await sleep(350);}}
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
    if(op===15){data=Buffer.alloc(184);data[9]=29;data[10]=72;}
    if(op===13)data=Buffer.alloc(16);
    if(op>=23 && op<=27){
      const token=input.readUInt32LE(16);
      if(op===23||op===24){
        if(op===24){assert.equal(token,motionWord);motionWord=offset;}
        data=Buffer.from('01040c3000000000','hex');data.writeUInt32LE(motionWord,4);
      }else{
        if(op===25){
          assert.equal(offset,motionWord);
          assert.ok(token&&(!motionID||motionID===token));
          series=motionID===token?rolls.h:rolls.v;motionID=token;cursor=0;
        }
        assert.equal(token,motionID);
        const count=op===26?Math.min(48,series.length-cursor):0;
        data=Buffer.alloc(8+5*count);data[0]=1;data[1]=count;data.writeUInt32LE(token,4);
        for(let i=0;i<count;i++,cursor++){
          const [t,x,y]=series[cursor],k=8+5*i;
          data.writeInt16LE(-x,k);data.writeInt16LE(-y,k+2);
          data[k+4]=Math.min(255,Math.round(t-(cursor?series[cursor-1][0]:0)));
        }
        if(op===27)motionID=0;
      }
    }
    if(op===21||op===22){
      assert.notEqual(role,3);
      if(op===22){
        assert.equal(input.readUInt32LE(16),palette);
        assert.ok(offset<=1);palette=offset;
      }
      data=Buffer.from([1,1,palette,0]);
    }
    if(op===19||op===20){
      assert.notEqual(role,3);
      if(op===20){
        assert.equal(input.readUInt32LE(16),flags);
        assert.ok(offset<=3);flags=offset;
      }
      data=Buffer.from([1,3,flags,0]);
    }
    if(op===17)data=Buffer.from('0103fa00dc85dc85','hex');
    if(op===1 && connects===4 && offset===2560)await sleep(750);
    const header=Buffer.alloc(32);[0,1,1,1,0,1,role,raw.length].forEach((n,i)=>header.writeUInt32LE(n,4*i));
    out.custom={call:{subsystemIndex:1,payload:Buffer.concat([header,data])}};
  }
  else if(req.keymap?.getKeymap){reads++;if(lag)await sleep(450);
    out.keymap={getKeymap:{layers:badMap?[]:layers,availableLayers:0,maxLayerNameLength:23}};}
  else if(req.keymap?.getPhysicalLayouts)out.keymap={getPhysicalLayouts:{activeLayoutIndex:0,layouts:[{name:'LisM',keys:board.layout}]}};
  else if(req.behaviors?.listAllBehaviors)out.behaviors={listAllBehaviors:{behaviors:names.map((_,i)=>i+1)}};
  else if(req.behaviors?.getBehaviorDetails){const i=req.behaviors.getBehaviorDetails.behaviorId;out.behaviors={getBehaviorDetails:{id:i,displayName:names[i-1]}};}
  else throw Error('unexpected '+JSON.stringify(req).slice(0,160));
  await emit({requestResponse:out},sid);
}
const old=ws.onmessage;
ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.method==='Runtime.bindingCalled'&&m.params.name==='sendNative')void handle(JSON.parse(m.params.payload)).catch(e=>{errs.push(e);console.error(String(e).slice(0,160));});else old(event);};
const size=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
const shot=async(name)=>{await sleep(140);await writeFile(dir+'/'+(owner==='work'?'':owner+'-')+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));};
const phase=name=>'document.querySelector(\'[role="dialog"][data-studio-phase="'+name+'"]\')';
const button=textButton('通过 BLE 连接'),home='http://127.0.0.1:4176/';
let script;
try{
  await send('Runtime.enable');await send('Page.enable');
  await send('Runtime.addBinding',{name:'sendNative'});
  script=await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.LisMNative={postMessage:s=>window.sendNative(s),setAppearance:()=>{}};'});
  await size(390,790);await send('Page.navigate',{url:home});
  await wait('location.href==="'+home+'" && '+button);
  await click(button);await wait(phase('opening'));await wait(phase('locked'));
  assert.equal(begin,1);assert.equal(reads,0);
  assert.ok((await evaluate(phase('locked')+'.innerText')).includes(['','Home','Work','独立右手'][role]));
  assert.equal(await evaluate(phase('locked')+'.querySelectorAll("svg rect").length'),42);
  await shot('unlock-phone');await size(884,674);await shot('unlock-fold');
  await click(textButton('检查解锁状态'));await wait('document.body.innerText.includes("仍未解锁")');assert.equal(begin,1);
  await click(textButton('断开配置连接'));await wait(button);await click(button);await wait(phase('locked'));
  assert.equal(begin,2);assert.equal(connects,2);
  await reply({session:session-1,event:'closed'});await sleep(100);assert.ok(await evaluate('!!'+phase('locked')));
  badMap=true;lag=true;await notifyLock(true);await wait(phase('reading'));await wait(phase('failed'));
  badMap=false;lag=false;await click(textButton('重新读取'));
  await wait('!document.querySelector("[role=dialog]") && document.body.innerText.includes("Game")');
  await sleep(850);assert.equal(begin,2);
  const before=reads,priorLocks=lockReads;
  await reply({session,event:'resumed'});await sleep(380);
  assert.equal(lockReads,priorLocks+1);assert.equal(begin,2);assert.equal(reads,before);
  await reply({session,event:'closed',error:'模拟断开'});await wait(button);
  await click(button);await wait(phase('locked'));assert.equal(begin,3);
  // Simulate a delayed, obsolete lock response racing a newer indication.
  delayLock=true;await reply({session,event:'resumed'});await sleep(80);await notifyLock(true);
  await wait('!document.querySelector("[role=dialog]") && document.body.innerText.includes("Game")');await sleep(700);
  assert.equal(begin,3);assert.equal(reads,before+1);
  await reply({session,event:'closed',error:'模拟断开'});await wait(button);
  await click(button);await wait(phase('locked'));assert.equal(begin,4);
  // No notification: bounded lock check should enter without a reconnect.
  unlocked=true;await wait('!document.querySelector("[role=dialog]") && document.body.innerText.includes("Game")');
  await wait('document.querySelector("progress")?.value==='+Math.floor(2560*100/raw.length));
  assert.ok(await evaluate('(()=>{const p=document.querySelector("progress").getBoundingClientRect();return p.width>30&&p.top>=64&&p.bottom<innerHeight&&p.left>=0&&p.right<innerWidth})()'));
  await shot('reading');
  await wait('!document.querySelector("progress")');
  await sleep(700);
  assert.equal(begin,4);assert.equal(connects,4);assert.equal(reads,before+2);
  assert.equal(ops[1],3*chunks);assert.equal(errs.length,0);
  await shot('editor-ble');
  await size(1440,960);
  await evaluate('Array.from(document.querySelectorAll("button,a")).find(e=>e.textContent.includes("时间参数"))?.click()');
  await wait('document.querySelector("[data-game-key=Z] input")');
  assert.deepEqual(await evaluate('[...document.querySelectorAll("[data-game-key] input")].map(el=>el.value)'),['1500','1500']);
  assert.ok(ops[17]>=1);
  await evaluate('Array.from(document.querySelectorAll("button,a")).find(e=>e.textContent.trim()==="设备")?.click()');
  await wait('document.body.innerText.includes("Studio R29")');
  const live='document.querySelector("[data-view=live]")',large='document.querySelector("[data-view=large]")';
  if(role===3){
    assert.equal(await evaluate(live+'===null'),true);
    assert.equal(await evaluate('document.querySelector("[data-preview-open]")===null'),true);
    assert.ok(!ops[19] && !ops[20] && !ops[21] && !ops[22]);
    assert.equal(await evaluate('!!document.querySelector("[data-palette]")'),false);
  }else{
    await wait(live);
    const vivid='document.querySelector("[data-palette=\'1\']")',classic='document.querySelector("[data-palette=\'0\']")';
    await wait(vivid+'?.getAttribute("aria-pressed")==="true"');
    assert.equal(await evaluate(vivid+'.textContent.trim()'),'Scanner');
    assert.equal(ops[21],1);assert.ok(!ops[22]);
    const preview='document.querySelector("[data-preview-open]")';
    const neutral=ops[20]||0;
    await click(preview);
    const suffix=role===1?'home':'work';
    await wait('document.querySelector("dialog[data-receiver-preview][open] img")?.src.includes("/'+suffix+'-r29.gif")');
    await click('document.querySelector("[data-receiver='+(role===1?'Work':'Home')+']")');
    await click('document.querySelector("[data-preview-close]")');
    await wait('!document.querySelector("[data-receiver-preview]")');
    assert.equal(ops[20]||0,neutral);
    assert.equal(await evaluate(live+'.getAttribute("aria-checked")'),'true');
    assert.equal(flags,1);
    assert.ok(!ops[20]&&!ops[22]);
    await click(classic);
    await wait(classic+'.getAttribute("aria-pressed")==="true" && !'+classic+'.matches(":disabled")');
    assert.equal(palette,0);assert.equal(flags,1);assert.equal(ops[22],1);
    await click(classic);assert.equal(ops[22],1);
    await click(preview);
    await wait('document.querySelector("dialog[data-receiver-preview][open] img")?.src.includes("/'+suffix+'-r29-classic.gif")');
    await click('document.querySelector("[data-preview-palette=\'1\']")');
    await wait('document.querySelector("dialog[data-receiver-preview][open] img")?.src.includes("/'+suffix+'-r29.gif")');
    await click('document.querySelector("[data-preview-close]")');
    await wait('!document.querySelector("[data-receiver-preview]")');
    assert.equal(palette,0);assert.equal(ops[22],1);
    await click(live);await wait(live+'.getAttribute("aria-checked")==="false" && !'+live+'.matches(":disabled")');
    assert.equal(flags,0);
    await click(vivid);
    await wait(vivid+'.getAttribute("aria-pressed")==="true" && !'+vivid+'.matches(":disabled")');
    assert.equal(flags,0);assert.equal(palette,1);assert.equal(ops[22],2);
    assert.equal(ops[21],3);
    await click(live);
    await wait(large+' && !'+large+'.matches(":disabled")');
    assert.equal(flags,1);
    await click(large);
    await wait(large+'.checked && !'+large+'.matches(":disabled")');
    assert.equal(flags,3);
    await size(390,820);
    await evaluate('document.querySelector("[data-prospector-view]").scrollIntoView({block:"center"})');
    await shot('layout-phone');
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await size(960,720);
    await evaluate('document.querySelector("[data-prospector-view]").scrollIntoView({block:"center"})');
    await shot('layout-fold');
    await click(live);await wait(live+'.getAttribute("aria-checked")==="false"');
    assert.equal(flags,2);
    assert.ok(ops[19]>=5 && ops[20]===4);
    assert.ok(!ops[2] && !ops[5]);
  }
  await size(1440,960);
  await evaluate('Array.from(document.querySelectorAll("nav button")).find(e=>e.textContent.trim().endsWith("模块"))?.click()');
  await wait('document.querySelector("[data-motion-start]")');
  await click('document.querySelector("[data-motion-start]")');
  await wait('document.querySelector("[data-motion-next]")');
  await click('document.querySelector("[data-motion-next]")');
  await wait('document.querySelector("[data-motion-result]")');
  assert.equal(motionWord,0);assert.equal(motionID,0);
  await click('document.querySelector("[data-motion-save]")');
  await wait('document.querySelector("[data-motion-panel]")?.innerText.includes("已保存到当前主控并回读确认")');
  assert.equal(motionWord,0x3c0003);assert.equal(ops[24],1);assert.equal(ops[25],2);
  assert.ok(ops[26]>=15&&ops[23]===2&&ops[27]===1&&!ops[2]&&!ops[5]);
  assert.equal(errs.length,0);
  console.log('PASS picker, waiting, manual check, close, retry, app switching, stale and missed notifications, disconnect/reconnect',{begin,reads,lockReads,writes,ops});
}catch(e){
  console.log('BLE loopback',String(e).slice(0,215),{begin,reads,lockReads,writes,ops});
  console.log((await evaluate('document.body.innerText')).slice(-570));await shot('ble-failure');throw e;
}finally{
  if(script)await send('Page.removeScriptToEvaluateOnNewDocument',script);
  await send('Page.navigate',{url:'about:blank'});ws.close();
}
