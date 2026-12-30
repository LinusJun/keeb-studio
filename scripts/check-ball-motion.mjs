import {send,wait,click,ws,assert,writeFile,evaluate} from './lism-cdp.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const path=process.env.LISM_AUDIT;
const selector=q=>'document.querySelector('+JSON.stringify('[data-motion-'+q+']')+')';
const panel=selector('panel');
async function snap(name){
  await evaluate(panel+'.scrollIntoView({block:"center"})');await sleep(230);
  assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  assert.ok(await evaluate(panel+'.scrollWidth<='+panel+'.clientWidth+1'));
  await writeFile(path+'/'+name+'.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
}
try {
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:360,height:820,deviceScaleFactor:1,mobile:true});
  await send('Page.navigate',{url:'http://127.0.0.1:4176/lism/demo/module'});
  await wait(selector('start'));await snap('ball-phone');
  const saved=selector('save');
  const medium='document.querySelector("[data-strength=\\"60\\"]")';
  await click(selector('start'));await click(selector('cancel'));
  await wait(panel+'?.innerText.includes("已取消")');assert.equal(await evaluate(saved+'.disabled'),true);
  await click(selector('start'));await wait(selector('axis="v"'));
  await sleep(1200);await snap('ball-progress');
  await wait(selector('next'));await click(selector('next'));await wait(selector('axis="h"'));
  await wait(selector('result'));
  const text=await evaluate(selector('result')+'.innerText');assert.match(text,/3° · 中/);
  assert.ok(await evaluate(medium+'.ariaPressed==="true"'));
  await snap('ball-recommend');await click(saved);
  await wait(panel+'?.innerText.includes("已保存到本次演示")');
  await click('Array.from('+panel+'.querySelectorAll("button")).find(b=>b.innerText==="重读")');
  await wait(selector('start'));await wait(panel+'?.innerText.includes("已保存 · 3° · 中")');
  assert.ok(await evaluate(saved+'.disabled'));
  await send('Emulation.setDeviceMetricsOverride',{width:880,height:750,deviceScaleFactor:1,mobile:true});
  await snap('ball-fold');
  for(const s of [40,80,0]){
    await click('document.querySelector("[data-strength=\\"'+s+'\\"]")');
    await click(saved);
    await wait(panel+'?.innerText.includes("已保存到本次演示")');
    assert.ok(await evaluate(saved+'.disabled'));
  }
  console.log('PASS R24 auto calibration · cancellation, vertical and horizontal samples, 3°/60%, verified save, reload, four levels, phone and fold',text);
} catch(e) {console.error(await evaluate('document.querySelector("[data-motion-panel]")?.innerText||document.body.innerText.slice(0,540)').catch(()=>''));throw e;}
finally {ws.close();}
