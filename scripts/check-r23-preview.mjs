/** Local release preview with an Android bridge that cannot touch hardware. */
import {send, wait, click, ws, assert, writeFile, evaluate} from './lism-cdp.mjs';
const dir=process.env.LISM_AUDIT;
assert.ok(dir);
const expression=selector=>'document.querySelector('+JSON.stringify(selector)+')';
const tap=selector=>click(expression(selector));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const screen=async(w,h)=>{
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:true});
  await pause(150);
};
const capture=async name=>{
  const result=await send('Page.captureScreenshot',{format:'png'});
  if(name) await writeFile(dir+'/'+name+'.png',Buffer.from(result.data,'base64'));
  return result.data;
};
const check=async(role,type,rev=23)=>{
  const img=expression('dialog[open] img');
  await wait(img+'?.complete && '+img+'.naturalWidth===280 && '+img+'.naturalHeight===240 && '+img+'.src.includes("'+role+'-r'+rev+'.'+type+'")');
  const metrics=await evaluate('(()=>{const d=document.querySelector("dialog[open]"), r=d.getBoundingClientRect(), i=d.querySelector("img").getBoundingClientRect();return [r.x,r.y,r.right<=innerWidth+0.5,r.bottom<=innerHeight+0.5,d.scrollWidth-d.clientWidth,i.width,i.height,d.scrollHeight-d.clientHeight]})()');
  const [x,y,right,bottom,overflow,w,h]=metrics;
  assert.ok(x>=0 && y>=0 && right && bottom && overflow<=1 && w>0 && Math.abs(w*6/7-h)<1,JSON.stringify(metrics));
  console.log('PASS',role,type,metrics.join(' '));
};
let bridge;
try{
  await send('Page.enable');
  bridge=(await send('Page.addScriptToEvaluateOnNewDocument',{source:'window.actions=[];window.visibility=[];window.LisMNative={postMessage:m=>actions.push(m),setPreviewOpen:v=>visibility.push(v)};'})).identifier;
  await screen(360,800);
  await send('Page.navigate',{url:'http://127.0.0.1:4176/'});
  await wait(expression('[data-preview-open]'));
  await capture('preview-start');
  assert.equal(await evaluate('document.querySelectorAll(".lism-preview img").length'),0);
  await tap('[data-preview-open]');
  await check('home','gif');
  await capture('preview-home');
  await tap('[data-preview-palette="0"]');await check('home','gif',20);
  await tap('[data-preview-palette="1"]');await check('home','gif');
  await tap('[data-receiver=Work]');
  await check('work','gif');
  await tap('[data-preview-replay]');
  await check('work','gif');
  await pause(160);
  const first=await capture('preview-work');
  await pause(1250);
  assert.notEqual(await capture(),first,'animated GIF should render successive frames');
  await tap('[data-preview-motion]');
  await check('work','png');
  await screen(915,376);
  await capture('preview-landscape');
  await check('work','png');
  await tap('[data-preview-motion]');
  await check('work','gif');
  await screen(320,568);
  await check('work','gif');
  await screen(884,716);
  await check('work','gif');
  await capture('preview-fold');
  await tap('[data-preview-close]');
  await wait('!document.querySelector("[data-receiver-preview]")');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-color-scheme',value:'dark'}]});
  await screen(390,844);await tap('[data-preview-open]');await check('home','png');await capture('preview-reduced');
  await tap('[data-preview-motion]');await check('home','gif');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait('!document.querySelector("[data-receiver-preview]")');
  assert.deepEqual(await evaluate('window.visibility'),[true,false,true,false]);
  assert.deepEqual(await evaluate('window.actions'),[]);
  console.log('PASS animation, poster, replay, repeat, 2 roles, reduce motion, dismiss and no calls to the device');
}finally{
  if(bridge)await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:bridge});
  await send('Emulation.setEmulatedMedia',{features:[]});
  await send('Page.navigate',{url:'about:blank'});ws.close();
}
