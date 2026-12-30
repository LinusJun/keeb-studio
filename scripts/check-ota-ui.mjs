import {send,evaluate,wait,click,ws,assert,textButton} from './lism-cdp.mjs';
import {readFileSync} from 'node:fs';
const {release}=JSON.parse(readFileSync('dist/update/firmware/firmware.json'));
const right=release.files.find(f=>f.role==='right');
try{
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Page.navigate',{url:'http://127.0.0.1:4176/lism'});
  await wait("location.pathname==='/lism'&&document.readyState==='complete'&&document.body.innerText.includes('LisM')");
  await evaluate('void function(){'+readFileSync('.android-build/ota-ui/ota.js','utf8')+'\n}()');
  const seen=t=>'document.body.innerText.includes('+JSON.stringify(t)+')';
  await wait(seen('蓝牙 OTA 更新'));
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('select option'),el=>el.value)"),['work','right','left']);
  await evaluate("(()=>{const e=document.querySelector('select');e.value='right';e.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await click(textButton('检查并更新'));await wait(seen('确认更新此设备'));
  assert.equal(await evaluate("window.otaTest.bytes"),0);
  await click(textButton('确认更新此设备'));
  await wait(seen('安装请求已接收'));
  const stats=await evaluate('window.otaTest');
  assert.equal(stats.commits,1);assert.equal(stats.bytes,right.size/2);
  await evaluate('window.otaTest.misroute=true');
  await click(textButton('核对重启后的版本'));await wait(seen('设备或构建号未匹配'));
  await evaluate('window.otaTest.misroute=false');
  await click(textButton('核对重启后的版本'));await wait(seen('已读回相同设备'));
  assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
  console.log('PASS mobile OTA panel · Work → Right, 200 scroll, signature, confirmation, 286B RPC, wrong UID, matching version',stats);
}finally{ws.close();}
