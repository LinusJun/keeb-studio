// Simulated serial ports in a throwaway localhost Chrome profile only.
// No request to a real USB device is allowed in this test.
import {send,evaluate,wait,click,ws,assert,writeFile,textButton} from './lism-cdp.mjs';
import {readFileSync} from 'node:fs';
const {release}=JSON.parse(readFileSync('dist/update/firmware/firmware.json'));
const site='http://127.0.0.1:4176';
const path=site+'/update/index.html';
const seen=s=>'document.body.innerText.includes('+JSON.stringify(s)+')';
const shot=async name=>writeFile('.android-build/'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
function simulation(r){
  if(location.origin!=='http://127.0.0.1:4176')return;
  const hw=window.fake={app:true,requested:0,granted:false,packets:0,state:'locked',wrong:false,bytes:0};
  const make=boot=>({
    getInfo:()=>boot?{usbVendorId:0x2886,usbProductId:0x0045}:{usbVendorId:0x1d50,usbProductId:0x615e},
    async open(options){
      if(options.baudRate!==115200)throw Error('bad baud');
      let sink;
      this.readable=new ReadableStream({start(c){sink=c;}});
      this.writable=new WritableStream({write(data){
        if(!boot){
          const text=new TextDecoder().decode(data);
          if(text==='zfu1 info\n'){
            const id=hw.wrong?'010203040506dead':'010203040506abcd';
            const s='zfu1 info product=linus-lism;side=home;version='+r.version+';compat=1;bootloader=adafruit-nrf52;fwid=0123;id='+id+';image=LISMFW1|xiao_ble|home|'+r.version+'|'+r.build+'|27000|e4000|ble1|END;state='+hw.state+';nonce=faf121aa\r\n';
            sink.enqueue(new TextEncoder().encode(s.slice(0,19)));sink.enqueue(new TextEncoder().encode(s.slice(19)));
          }else if(text==='zfu1 boot faf121aa\n' && hw.state==='ready'){
            sink.enqueue(new TextEncoder().encode('zfu1 ok\r\n'));setTimeout(()=>{hw.app=false;},360);
          }else throw Error('Bad transition');
        }else{
          const frame=[];
          for(let i=1;i<data.length-1;i++)frame.push(data[i]===219?(data[++i]===220?192:219):data[i]);
          const h=((frame[0]+1)&7)<<3;
          sink.enqueue(Uint8Array.of(192,h,0,0,(256-h)&255,192));hw.packets++;
          if(frame[4]===4)hw.bytes+=frame.length-10;
          if(frame[4]===5){hw.wrong=true;setTimeout(()=>{hw.app=true;},330);}
        }
      }});
    },
    async close(){this.readable=this.writable=null;},
    async setSignals(o){if(!o.dataTerminalReady)throw Error('missing DTR');}
  });
  const app=make(false),boot=make(true);
  Object.defineProperty(navigator,'serial',{configurable:true,value:{
    async getPorts(){return hw.app?[app]:hw.granted?[boot]:[];},
    async requestPort({filters}){
      hw.requested++;
      if(hw.cancel){hw.cancel=false;throw new DOMException('Cancelled','NotFoundError');}
      const p=hw.app?app:boot;
      if(!filters.some(f=>f.usbProductId===p.getInfo().usbProductId))throw Error('bad filters');
      if(!hw.app)hw.granted=true;return p;
    }
  }});
}
const size=(width,height)=>send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
const button=s=>click(textButton(s));
let injector;
try{
  await send('Page.enable');
  await size(1260,860);
  await send('Page.navigate',{url:site+'/lism'});
  await wait('document.querySelector("a[href*=\'update/index.html\']")');
  assert.equal(await evaluate('document.querySelector("a[href*=\'update/index.html\']").href'),path);
  await send('Page.navigate',{url:path});await wait(seen('签名已验证'));
  await shot('update-r9');await size(390,844);
  await wait('innerWidth===390');await click('document.querySelector("summary")');
  assert.equal(await evaluate('document.querySelectorAll(".downloads button").length'),6);
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  await shot('update-r9-mobile');
  await size(1260,860);
  injector=(await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+simulation.toString()+')('+JSON.stringify(release)+')'})).identifier;
  await send('Page.reload',{ignoreCache:true});
  await wait('!!window.fake && '+seen('签名已验证'));
  await evaluate('fake.cancel=true');
  await button('连接 USB 设备');await wait(seen('已取消选择'));
  await button('连接 USB 设备');await wait(seen('已是当前版本'));
  assert.ok(await evaluate(textButton('重新安装')+'.disabled'));
  await shot('update-r9-connected');
  await click('document.querySelector("input")');await button('重新安装');
  await wait('document.querySelector("[role=alert]")?.textContent.includes("Device")');
  assert.ok(await evaluate('fake.app && fake.packets===0'));
  await evaluate('fake.state="ready";fake.cancel=true');
  await click('document.querySelector("input")');await button('重新安装');
  await wait(textButton('选择 Bootloader 串口'));await button('选择 Bootloader 串口');await wait(seen('已取消选择'));
  assert.ok(await evaluate('!fake.app && fake.packets===0'));
  await button('选择 Bootloader 串口');await wait('fake.packets>0');
  const timeout=Date.now()+90000;
  while(Date.now()<timeout && !await evaluate(seen('当前接入的设备与之前不同')))await new Promise(r=>setTimeout(r,400));
  await wait(seen('当前接入的设备与之前不同'));
  assert.equal(await evaluate(seen('更新完成')),false);
  assert.equal(await evaluate('fake.bytes'),release.files.find(f=>f.role==='home').size/2);
  await evaluate('fake.wrong=false');await button('重新核对版本');await wait(seen('更新完成'));
  const stats=await evaluate('fake');
  await button('连接下一块设备');await wait(seen('签名已验证'));
  assert.ok(await evaluate('!document.querySelector(".identity")'));
  console.log('PASS production page, desktop, phone, 6 downloads, cancel twice, lock, consent, full simulated Home transfer, wrong reboot ID rejected, exact readback, next board',stats.packets,stats.bytes);
}catch(e){
  console.error(e.message,await evaluate('document.body.innerText.slice(0,450)'));process.exitCode=1;
}finally{
  if(injector)await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:injector});
  await send('Page.navigate',{url:'about:blank'});ws.close();
}
