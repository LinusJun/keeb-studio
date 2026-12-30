/** Local build only, using the in-memory demo. No access to BLE, USB or existing browser state. */
import {send,wait,click,ws,assert,writeFile,input,textButton,evaluate} from './lism-cdp.mjs';
import {CLIENT_RELEASE} from '../src/lib/client-release.ts';
const host='http://127.0.0.1:4176';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const ready=t=>'document.body.innerText.includes('+JSON.stringify(t)+')';
const capture=async name=>writeFile('.android-build/r12-'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
const size=async(width,height)=>{await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1000});await pause(240);};
async function check(name){
  await pause(420);
  const m=await evaluate('[innerWidth,document.documentElement.scrollWidth,document.body.innerText.match(/[ぁ-ヿ]|此项说明暂不可用/g)]');
  assert.ok(m[0]>=m[1],name+' overflow: '+m);
  assert.equal(m[2],null,name+' missing translation');
  await capture(name);console.log('OK',name,m[0]);
}
async function go(path,condition){
  await send('Page.navigate',{url:host+(path?'/lism/demo/'+path:'/')});
  await wait('location.origin==="'+host+'"&&location.pathname==="'+(path?'/lism/demo/'+path:'/')+'"&&('+condition+')');
}
const box='document.querySelector("[data-circle-box]")';
const pick='[...document.querySelectorAll("main svg[role=img] g")].filter(g=>g.style.cursor==="pointer")[0]';
const setValue=async(selector,v)=>evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(v)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
try{
  await send('Page.enable');
  await size(360,800);
  await go('',ready('更新说明'));await check('phone');
  await click('document.querySelector("button[aria-haspopup=dialog]")');
  await wait('document.querySelector("dialog[open]")');await check('release');await click(textButton('关闭'));
  await go('connection','document.querySelector("[data-links]")');
  await click(textButton('实时查看 60 秒'));await wait(textButton('停止刷新'));await check('link');await click(textButton('停止刷新'));
  await go('device',ready('Studio R'+CLIENT_RELEASE));await check('device');
  await go('appearance',ready('图例颜色'));
  await evaluate('document.querySelector("main input[type=color]:last-of-type")?.scrollIntoView()');
  await evaluate('[...document.querySelectorAll("main input[type=color]")].at(-1).scrollIntoView({block:"center"})');
  await check('legend');
  await go('module',input);
  await click(box+'.closest("details").querySelector("summary")');
  await click(textButton('开始测量'));await wait(textButton('结束测量'));
  await evaluate('(()=>{const e='+box+';for(let i=0;i<100;i++){const a=i*Math.PI/25;e.dispatchEvent(new PointerEvent("pointermove",{pointerType:"mouse",movementX:Math.round(10*Math.cos(a)),movementY:Math.round(5*Math.sin(a))}));}})()');
  await pause(150);await click(textButton('结束测量'));
  await wait(ready('填入建议值'));await check('circle');
  await click('[...document.querySelectorAll("button")].find(b=>b.innerText.includes("填入建议值"))');
  assert.ok(Number(await evaluate('document.querySelector("[data-axis=y]").value'))>1.8);
  await go('keymap',pick);await pause(600);await click(pick);await pause(450);await check('editor');
  console.log(await evaluate('[...document.querySelectorAll("main input")].map(e=>e.placeholder)'));
  await size(884,730);await check('fold');
  await size(1440,950);await check('desktop');
  if(await evaluate('!!document.querySelector("input[placeholder*=搜索]")')){
    await setValue('input[placeholder*=搜索]','esc');await check('search');
  }
  await size(915,412);await check('landscape');
} finally{ws.close();}
