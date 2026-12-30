import {initialOptions,encodeOptions} from '../src/lib/device-options.ts';
/** Loopback only. Emulate Android USB CDC with real Studio wire codecs and the model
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
// The R30 factory export matches all three R26 configuration fixtures.
const dir=process.env.LISM_AUDIT || 'test/fixtures/r26';
const owner=process.env.LISM_OWNER||'work';
const role={home:1,work:2,right:3}[owner];
assert.ok(role);
const raw=await readFile(dir+'/'+owner+'-model.bin'),chunks=Math.ceil(raw.length/256), model=new LisMModel(new Uint8Array(raw)),names=model.names();
const layers=Array.from({length:8},(_,id)=>({id,name:model.text(O.layers+24*id,24),
 bindings:Array.from({length:58},(_,p)=>{const b=model.binding(LisMModel.position(id,p));return {...b,behaviorId:names.indexOf(b.name)+1};})}));
const otaMode=process.env.LISM_USB_UPDATE==='1';
const loseApply=process.env.LISM_USB_DROP_APPLY==='1';
const catalog=otaMode?JSON.parse(await readFile('dist/update/firmware/firmware.json','utf8')).release:null;
const ota=otaMode?await readFile('dist/update/ota/'+catalog.files.find(f=>f.role===owner).file.replace('.uf2','.lismota')):null;
if(otaMode){
  assert.equal(catalog.version,30);
  assert.equal(catalog.build,'1977a927ec4a04b1');
  assert.equal(ota[8],role);
  assert.equal(ota[9],catalog.version);
  assert.equal(ota.subarray(56,64).toString('hex'),catalog.build);
}
const legacy=process.env.LISM_LEGACY_USB==='1';
let oldBuild=false,legacyPrompts=0;
const revision=()=>otaMode&&boot===1?(legacy?27:28):30;
let usbMode=false,physical=false,boot=1,bytes=0,applies=0,cancels=0,validated=false,incorrect=false,dropDuring=false;
const foreground=[];
const disturbance=process.env.LISM_USB_GLITCH||'';
const before=process.env.LISM_EXPECT_R25==='1';
let closed=0,missed=0,cut=0,stale=null;
async function fragment(sid,b){await reply({session:sid,event:'data',data:b.toString('base64')});}
let failure='',queryIds=[],listIds=[],ignoredBegins=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let unlocked=false,begin=0,session=0,connects=0,reads=0,lockReads=0,writes=0,lag=false,delayLock=false,badMap=false;
import rolls from '../test/fixtures/ball-19mm-hood-v2.json' with {type:'json'};
let motionWord=0,motionID=0,series=[],cursor=0;
let flags=1,palette=1;const ops={},errs=[];
const frame=data=>Buffer.from([171,...Array.from(data).flatMap(b=>[171,172,173].includes(b)?[172,b]:[b]),173]);
async function reply(obj){await evaluate('window.lismNativeReply('+JSON.stringify(obj)+')');}
async function emit(obj,sid=session){
  const b=frame(Response.encode(Response.create(obj)).finish());
  for(let i=0;i<b.length;i+=64)await reply({session:sid,event:'data',data:b.subarray(i,i+64).toString('base64')});
}
async function notifyLock(state){unlocked=state;await emit({notification:{core:{lockStateChanged:+state}}});}
async function handle({id,method,args}){
  const done=value=>reply({id,ok:true,value});
  if(method==='select'||method==='connect')throw Error('USB must never call the Bluetooth picker');
  if(method==='connectUsb'){
    session++;connects++;unlocked=false;
    if(connects===1)return reply({id,ok:false,error:'未获 USB 授权，请重试并选择允许'});
    await sleep(660);return done({session,name:'LisM'});}
  if(method==='disconnect'){closed++;return done(true);}
  if(method==='cancel')return done(true);
  if(method==='transferMode'){
    assert.ok(otaMode && args.usb && args.session===session);
    usbMode=args.active;foreground.push(usbMode);return done(true);
  }
  assert.equal(method,'write');assert.equal(args.session,session);
  const sid=session,wire=Buffer.from(args.data,'base64'),buf=[];
  assert.equal(wire[0],171);assert.equal(wire.at(-1),173);
  for(let i=1;i<wire.length-1;i++)buf.push(wire[i]===172?wire[++i]:wire[i]);
  const req=Request.decode(Uint8Array.from(buf)),out={requestId:req.requestId};
  await done(true);writes++;
  if(failure && req.core?.getDeviceInfo){
    queryIds.push(req.requestId);
    if(failure==='unplug'){await reply({session:sid,event:'closed',error:'USB 已拔出'});return;}
    if(failure==='cancel'||failure==='silence')return;
    if(failure==='recover'){
      if(queryIds.length===1)return;
      assert.equal(queryIds.length,2);
      assert.notEqual(queryIds[0],req.requestId);
      await emit({requestResponse:{requestId:queryIds[0],meta:{simpleError:1}}},sid);
    }
  }
  if(failure==='recover' && req.custom?.listCustomSubsystems){
    listIds.push(req.requestId);
    if(listIds.length===1)return;
    assert.notEqual(listIds[0],req.requestId);
  }
  if(failure==='begin' && req.custom?.call?.payload[0]===10){ignoredBegins++;return;}
  if(req.core?.getDeviceInfo){await sleep(260);out.core={getDeviceInfo:{name:'LisM'}};}
  else if(req.core?.getLockState){lockReads++;out.core={getLockState:+unlocked};if(delayLock){delayLock=false;await sleep(350);}}
  else if(req.custom?.listCustomSubsystems)out.custom={listCustomSubsystems:{subsystems:[{index:1,identifier:'linus__lism_v1'}]}};
  else if(req.custom?.call){
    const input=Buffer.from(req.custom.call.payload),op=input[0],offset=input.readUInt32LE(12);
    ops[op]=(ops[op]||0)+1;
    let data=Buffer.alloc(0);
    if(op===10){
      assert.equal(offset,0x31425355);begin++;
      unlocked=begin>=2;
      if(unlocked)data=Buffer.from('USB1');
    }
    if(op!==10 && op!==0)assert.ok(unlocked,'requested configuration while locked');
    if([1,8,12].includes(op))data=raw.subarray(offset,offset+256);
    if(op===11)data=Buffer.concat(names.slice(offset,offset+7).map((n,i)=>{const b=Buffer.alloc(36);b.writeUInt32LE(offset+i+1);b.write(n,4);return b;}));
    if(op===28){data=Buffer.alloc(52);data.writeUInt32LE(1);data.set(encodeOptions(initialOptions()),4);}
    if(op===30)data=Buffer.from([1,0,2,8,201,198,127,127,127,0,0,0,0,0,0,0]);
    if(op===31)data=Buffer.from([0]);
    if(op===15){data=Buffer.alloc(184);data[9]=revision();data[10]=72;}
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
    
    const header=Buffer.alloc(32);[0,boot,1,1,0,1,role,raw.length].forEach((n,i)=>header.writeUInt32LE(n,4*i));
    if(disturbance==='overflow' && op===26 && ops[26]===2){
      header.writeInt32LE(-139);data=Buffer.alloc(0);missed++;
    }
    if(op===16){
      assert.ok(otaMode && input.length<=286);assert.equal(offset,0x31425355);
      assert.equal(input.readUInt32LE(4),boot);
      const q=input.subarray(20),fn=q[1];assert.equal(q[0],role);
      data=Buffer.alloc(16);
      if(revision()<28 && !physical){legacyPrompts++;assert.equal(fn,6);header.writeInt32LE(-13);data=Buffer.alloc(0);}
      else if(fn===6){if(revision()===30&&!oldBuild)ota.copy(data,0,56,64);else Buffer.from(revision()===27?"17993a66bf95ef5b":"42707b29a49e078b","hex").copy(data);data[8]=incorrect?8:7;}
      else if(fn===0){data.set([role,revision(),100,7,66,0,0,0,7]);}
      else{
        assert.equal(q.readUInt32LE(2),66);assert.ok(usbMode);
        if(fn===1){assert.deepEqual(q.subarray(10),ota.subarray(0,128));bytes=0;validated=false;}
        else if(fn===2){
          assert.equal(q.readUInt32LE(6),bytes);assert.equal(q.length,266);
          assert.deepEqual(q.subarray(10),ota.subarray(128+bytes,128+bytes+256));
          bytes+=256;
          if(dropDuring && bytes===1024)await sleep(400);
        }else if(fn===3){assert.equal(bytes,ota.length-128);validated=true;}
        else if(fn===4){assert.ok(validated);applies++;if(loseApply)return;}
        else if(fn===5){assert.equal(applies,0);cancels++;}
        else throw Error('unexpected update op');
        data.writeUInt32LE(bytes);data[4]=66;data[8]=fn;data[9]=role;
      }
    }
    out.custom={call:{subsystemIndex:1,payload:Buffer.concat([header,data])}};
  }
  else if(req.keymap?.getKeymap){reads++;if(lag)await sleep(450);
    out.keymap={getKeymap:{layers:badMap?[]:layers,availableLayers:0,maxLayerNameLength:23}};}
  else if(req.keymap?.getPhysicalLayouts)out.keymap={getPhysicalLayouts:{activeLayoutIndex:0,layouts:[{name:'LisM',keys:board.layout}]}};
  else if(req.behaviors?.listAllBehaviors)out.behaviors={listAllBehaviors:{behaviors:names.map((_,i)=>i+1)}};
  else if(req.behaviors?.getBehaviorDetails){const i=req.behaviors.getBehaviorDetails.behaviorId;out.behaviors={getBehaviorDetails:{id:i,displayName:names[i-1]}};}
  else throw Error('unexpected '+JSON.stringify(req).slice(0,160));
  if(disturbance){
    const op=req.custom?.call?.payload[0];
    const answer={requestResponse:out};
    const pkt=frame(Response.encode(Response.create(answer)).finish());
    if(disturbance==='snapshot'&&op===1&&ops[1]===chunks-1){
      // A partial response immediately followed by the next complete SOF.
      await fragment(sid,pkt.subarray(0,29));cut++;
    }
    if(disturbance==='read'&&op===1&&ops[1]===chunks){
      stale=answer;missed++;return;
    }
    if(stale){
      const old=stale;stale=null;
      assert.notEqual(req.requestId,old.requestResponse.requestId);
      await emit(old,sid);
    }
    if(disturbance==='roll' && op===26 && ops[26]===3){
      assert.ok(pkt.length>128);
      await fragment(sid,pkt.subarray(0,64));
      await fragment(sid,pkt.subarray(128));cut++;return;
    }
    if(disturbance==='missing'&&op===26&&ops[26]===2){missed++;return;}
    if(disturbance==='stress' && op===26){
      await fragment(sid,Buffer.from([173,171,10,4,8,172])); // incomplete escape, then junk and an invalid envelope
      await fragment(sid,Buffer.from([9,173,171,10,3,128,128,128,173]));cut++;
      for(let i=0;i<pkt.length;){const len=[1,63,64,7,32][i%5];await fragment(sid,pkt.subarray(i,i+len));i+=len;}
      return;
    }
  }
  await emit({requestResponse:out},sid);
}
const old=ws.onmessage;
ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.method==='Runtime.bindingCalled'&&m.params.name==='sendNative')void handle(JSON.parse(m.params.payload)).catch(e=>{errs.push(e);console.error(String(e).slice(0,160));});else old(event);};
const size=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
const shot=async(name)=>{await sleep(140);await writeFile(dir+'/'+(owner==='work'?'':owner+'-')+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));};
const phase=name=>'document.querySelector(\'[role="dialog"][data-studio-phase="'+name+'"]\')';
const button=textButton('通过 USB 连接'),home='http://127.0.0.1:4176/';
let script;
try{
  await send('Runtime.enable');await send('Page.enable');
  await send('Runtime.addBinding',{name:'sendNative'});
  script=await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.LisMNative={postMessage:s=>window.sendNative(s),setAppearance:()=>{}};'});
  await size(390,790);await send('Page.navigate',{url:home});
  await wait('location.href==="'+home+'" && '+button);
  if(disturbance){
    connects=1;begin=1;
    await size(1450,900);
    await click(button);
    const ready='document.querySelector("nav") && document.body.innerText.includes("GameJoystick")';
    if(disturbance!=='snapshot'||!before){
      await wait(ready);await wait('!document.querySelector("progress")');
      await evaluate('Array.from(document.querySelectorAll("nav button")).find(e=>e.textContent.trim().endsWith("模块"))?.click()');
      await wait('document.querySelector("[data-motion-start]")');
      await click('document.querySelector("[data-motion-start]")');
    }
    if(before){
      await sleep(1400);await wait(button);
      assert.equal(closed,1);
      assert.equal(cut+missed,1);
      console.log('REPRO R25',disturbance,'native disconnect by client without detach / reboot', {closed,cut,missed,writes,boot});
    }else{
      if(disturbance==='cancel'){
        await wait('document.querySelector("[data-motion-cancel]")');
        await click('document.querySelector("[data-motion-cancel]")');
        await wait('document.querySelector("[data-motion-start]:not(:disabled)")');
        assert.equal(motionID,0);assert.equal(ops[27],1);assert.equal(ops[24]??0,0);
        await click('document.querySelector("[data-motion-start]")');
      }
      if(['missing','roll','overflow'].includes(disturbance)){
        await wait('document.querySelector("[data-motion-panel]")?.innerText.includes("重新测量")');
        await wait('document.querySelector("[data-motion-start]:not(:disabled)")');
        assert.equal(ops[27],1);assert.equal(motionID,0);assert.equal(ops[26],disturbance==='roll'?3:2);
        assert.equal(closed,0);assert.equal(ops[24]??0,0);
        await click('document.querySelector("[data-motion-start]")');
      }
      await wait('document.querySelector("[data-motion-next]")');
      if(disturbance==='pause'){
        const polls=ops[26];
        await size(884,674);await sleep(3350);await size(1450,900);
        assert.equal(ops[26],polls);assert.equal(ops[25],1);
      }
      await click('document.querySelector("[data-motion-next]")');
      await wait('document.querySelector("[data-motion-result]")');
      assert.equal(ops[10],1);assert.equal(motionWord,0);assert.equal(motionID,0);
      assert.equal(closed,0);assert.equal(errs.length,0);assert.ok(cut+missed||disturbance==='cancel'||disturbance==='pause');
      if(disturbance==='read')assert.equal(ops[1],chunks+1);
      await evaluate('Array.from(document.querySelectorAll("nav button")).find(e=>e.textContent.trim().endsWith("设备"))?.click()');
      await wait('document.body.innerText.includes("Studio R30")');
      await reply({event:'closed',session,error:'USB 已拔出，请重新连接接收器'});
      await wait('document.body.innerText.includes("USB 已拔出")');
      console.log('PASS USB',owner,disturbance,'no disconnect or repeated BEGIN, complete calibration, ordinary settings readable, real detach reported',{cut,missed,writes,polls:ops[26]});
    }
  }else if(otaMode){
    const seen=t=>'document.body.innerText.includes('+JSON.stringify(t)+')';
    const device=async()=>{
      await click(button);await wait(seen('0 Base')+' || '+seen('USB 固件更新'));
      await wait('!document.querySelector("progress")');await sleep(350);
      await size(1350,900);
      await evaluate('Array.from(document.querySelectorAll("button,a")).find(e=>e.textContent.trim()==="设备")?.click()');
      await wait(seen('USB 固件更新'));
      await wait(seen('随附固件 R30'));
      assert.ok(!await evaluate('document.querySelector("select[aria-label=更新目标]")!==null'));
      assert.equal(await evaluate(seen((owner==='work'?'Work':'Home')+' 接收器 · USB 直连')),true);
      await size(884,674);await sleep(150);
    };
    connects=1;begin=1;await device();
    await click(textButton('检查并更新'));
    if(legacy){
      await wait(seen('等待键盘解锁'));
      await shot('usb-ota-legacy');assert.equal(bytes,0);assert.equal(foreground.length,0);
      assert.ok(legacyPrompts>0);physical=true;
    }
    await wait(seen('确认更新此设备'));
    assert.equal(physical,legacy);
    assert.equal(await evaluate(seen('等待键盘解锁')),false);
    assert.equal(bytes,0);assert.equal(applies,0);
    if(!legacy)assert.equal(legacyPrompts,0);
    await shot('usb-ota-verify');
    dropDuring=true;await click(textButton('确认更新此设备'));await click(textButton('取消传输'));
    await wait(seen('已停止操作'));assert.equal(applies,0);
    assert.equal(cancels,1);assert.deepEqual(foreground,[true,false]);
    dropDuring=false;
    await click(textButton('检查并更新'));await wait(seen('确认更新此设备'));
    await click(textButton('确认更新此设备'));
    await wait(seen('正在通过 USB 传输'));await shot('usb-ota-transfer');
    for(let i=0;i<600 && !applies && !errs.length;i++)await sleep(200);
    if(loseApply){
      await wait(button);
      assert.equal(applies,1);assert.equal(cancels,1);
      assert.ok(await evaluate('localStorage.getItem("lism.ota.pending.'+owner+'")'));
      console.log('PASS dropped USB APPLY acknowledgement: no replay or auto-cancel, pending receipt retained');
    }else{
      await wait(seen('安装请求已接收'));
      assert.deepEqual(foreground,[true,false,true,false]);
      await click(textButton('核对重启后的版本'));await wait(seen('尚未检测到接收器重启'));
      await reply({session,event:'closed',error:'USB 已拔出'});await wait(button);
    }
    assert.equal(bytes,ota.length-128);assert.equal(applies,1);assert.equal(errs.length,0);
    await wait(seen('USB 更新待核对'));await shot('usb-ota-reboot');
    boot=2;incorrect=true;physical=false;await device();
    await click(textButton('核对重启后的版本'));await wait(seen('设备或构建号未匹配'));
    assert.equal(physical,false);
    incorrect=false;oldBuild=true;physical=false;
    await click(textButton('核对重启后的版本'));await wait(seen('设备或构建号未匹配'));
    assert.equal(physical,false);
    assert.ok(await evaluate('localStorage.getItem("lism.ota.pending.'+owner+'")'));
    assert.equal(applies,1);
    oldBuild=false;await click(textButton('核对重启后的版本'));await wait(seen('已读回相同设备'));
    assert.equal(physical,false);
    assert.equal(await evaluate(seen('已读回相同设备，当前为 R30 · '+catalog.build)),true);
    await shot('usb-ota-verified');
    assert.equal(applies,1);assert.equal(errs.length,0);
    assert.equal(await evaluate('localStorage.getItem("lism.ota.pending.'+owner+'")'),null);
    console.log('PASS Android USB signed update',owner,bytes,'bytes',bytes/256,'packets, matched USB1 session, cancel, single APPLY, same boot rejected, reconnect, wrong UID rejected, previous build rejected, build verified',legacy?'R27 one initial unlock only':'R28 no physical unlock');
  }else{
  // Permission denied. A retry in the same WebView must not get 'already open'.
  await click(button);
  await wait('document.body.innerText.includes("未获 USB 授权")');
  await wait(button);
  failure='silence';await click(button);await wait(phase('handshake'));
  assert.equal(await evaluate(phase('handshake')+'.querySelector("[aria-current=step]").textContent'),'确认接收器');
  await wait('document.body.innerText.includes("USB 已授权，正在等接收器")');
  await shot('usb-handshake');
  await wait('document.body.innerText.includes("已发 3 帧，收到 0 字节")');
  assert.equal(new Set(queryIds).size,3);assert.equal(queryIds.length,3);
  assert.equal(begin,0);await shot('usb-no-reply');
  queryIds=[];failure='cancel';
  await click(button);await wait(phase('handshake'));await sleep(100);
  await click(textButton('取消连接'));await wait('!document.querySelector("[role=dialog]")');
  await sleep(1250);assert.equal(queryIds.length,1);assert.equal(begin,0);
  queryIds=[];failure='unplug';await click(button);
  await wait('document.body.innerText.includes("USB 已拔出")');
  await sleep(1200);assert.equal(queryIds.length,1);assert.equal(begin,0);
  if(owner==='work'){
    failure='begin';await click(button);
    await wait('document.body.innerText.includes("确认配置会话超时")');
    assert.equal(ignoredBegins,1);assert.equal(begin,0);
  }
  queryIds=[];failure='recover';
  await click(button);await wait(phase('opening'));
  assert.ok(!(await evaluate(phase('opening')+'.innerText')).includes('按键解锁'));
  assert.equal(await evaluate(phase('opening')+'.querySelector("button").innerText'),'取消连接');
  await shot('permission-usb');
  await wait(phase('locked')); // R15's BEGIN has no grant acknowledgment
  assert.equal(queryIds.length,2);assert.equal(listIds.length,2);
  failure='';
  assert.equal(begin,1);assert.equal(reads,0);
  assert.ok((await evaluate(phase('locked')+'.innerText')).includes('旧版'));
  await click(textButton('断开配置连接'));await wait(button);
  await click(button);
  const ready='!document.querySelector("[role=dialog]") && document.body.innerText.includes("0 Base")';
  await wait(ready);await wait('!document.querySelector("progress")');await sleep(550);
  assert.equal(begin,2);assert.equal(reads,1);assert.equal(ops[1],chunks);
  const before=lockReads;
  await reply({session,event:'resumed'});await sleep(550);
  assert.equal(lockReads,before+1);assert.equal(begin,2);
  await reply({session,event:'closed',error:'USB 已拔出'});await wait(button);
  await click(button);await wait(ready);await sleep(600);
  await reply({session:session-1,event:'closed',error:'old session'});
  await wait(ready);
  assert.equal(begin,3);assert.equal(reads,2);assert.equal(ops[1],2*chunks);
  assert.equal(errs.length,0);
  await shot('editor-usb');
  await size(884,674);
  await wait('document.body.innerText.includes("Game")');
  await shot('editor-usb-fold');
  await size(1440,960);
  await evaluate('Array.from(document.querySelectorAll("button,a")).find(e=>e.textContent.includes("时间参数"))?.click()');
  await wait('document.querySelector("[data-game-key=Z] input")');
  assert.deepEqual(await evaluate('[...document.querySelectorAll("[data-game-key] input")].map(el=>el.value)'),['1500','1500']);
  assert.ok(ops[17]>=1);
  await evaluate('Array.from(document.querySelectorAll("button,a")).find(e=>e.textContent.trim()==="设备")?.click()');
  await wait('document.body.innerText.includes("Studio R30")');
  assert.ok((await evaluate('document.body.innerText')).includes('USB 配置已授权'));
  assert.equal(await evaluate('!!document.querySelector("[data-ota-role]")'),false);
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
    await wait('document.querySelector("dialog[data-receiver-preview][open] img")?.src.includes("/'+suffix+'-r30.gif")');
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
    await wait('document.querySelector("dialog[data-receiver-preview][open] img")?.src.includes("/'+suffix+'-r30-classic.gif")');
    await click('document.querySelector("[data-preview-palette=\'1\']")');
    await wait('document.querySelector("dialog[data-receiver-preview][open] img")?.src.includes("/'+suffix+'-r30.gif")');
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
    await shot('usb-layout-phone');
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await size(960,720);
    await evaluate('document.querySelector("[data-prospector-view]").scrollIntoView({block:"center"})');
    await shot('usb-layout-fold');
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
  assert.equal(ops[10],3);assert.equal(ignoredBegins,owner==='work'?1:0);
  console.log('PASS Android USB, permission denial, legacy lock, automatic BEGIN, 64-byte fragmentation, full load, resume, detach, reconnect, stale event, display write and readback',{begin,reads,lockReads,writes,ops});
  }
}catch(e){
  console.log('USB loopback',String(e).slice(0,215),{begin,reads,lockReads,writes,ops});
  console.log((await evaluate('document.body.innerText')).slice(-570));await shot('usb-failure');throw e;
}finally{
  if(script)await send('Page.removeScriptToEvaluateOnNewDocument',script);
  await send('Page.navigate',{url:'about:blank'});ws.close();
}
