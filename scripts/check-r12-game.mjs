/** Isolated production bundle regression. No physical keyboard is opened. */
import {send,wait,click,ws,assert,writeFile,evaluate} from './lism-cdp.mjs';
const host='http://127.0.0.1:4176/lism/demo/timing';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const resize=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<950});await sleep(220);};
const item=(key,sel)=>'document.querySelector("[data-game-key='+key+'] '+sel+'")';
const button=k=>item(k,'button'), range=k=>item(k,'input');
const save='document.querySelector("[data-game-save]")';
const values='[...document.querySelectorAll("[data-game-key]")].map(f=>[f.querySelector("button").getAttribute("aria-checked"),f.querySelector("input").value])';
async function adjust(key,ms){
  await evaluate('(()=>{const e='+range(key)+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"'+ms+'");e.dispatchEvent(new Event("input",{bubbles:true}));})()');
}
async function shot(tag,w,h){
  await resize(w,h);
  if(tag==='phone')await evaluate('window.scrollTo(0,0)');
  else await evaluate('document.querySelector("[data-game-hold]").scrollIntoView({block:"center"})');
  await sleep(300);
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
  assert.equal(await evaluate('document.querySelector("[data-game-hold]").textContent.includes("原位置已改键")'),false);
  await writeFile('.android-build/r12-game-'+tag+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log('OK',tag,w);
}
try{
  await send('Page.enable');await resize(360,820);await send('Page.navigate',{url:host});
  await wait('location.href==="'+host+'" && '+button('F')+' && !'+button('F')+'.matches(":disabled")');
  await sleep(500);
  assert.deepEqual(await evaluate(values),[['true','1500'],['true','1500']]);
  await shot('phone',360,820);
  await click(button('F'));await adjust('F',3200);await adjust('Z',1400);
  await wait('!'+save+'.disabled');await click(save);
  await wait('document.querySelector("[data-game-hold]").innerText.includes("仅在本次演示中生效")');
  assert.deepEqual(await evaluate(values),[['false','3200'],['true','1400']]);
  await shot('fold',884,720);
  await click(button('Z'));await click(button('F'));await adjust('F',500);await adjust('Z',5000);await click(save);
  await wait('document.querySelector("[data-game-hold]").innerText.includes("仅在本次演示中生效")');
  assert.deepEqual(await evaluate(values),[['true','500'],['false','5000']]);
  await shot('desktop',1440,900);await shot('landscape',915,430);
  console.log('PASS independent controls, save and readback, endpoints, 4 layouts');
}finally{ws.close();}
