/** Local demo only. Does not open Bluetooth or a serial port. */
import {send,evaluate,wait,click,ws,assert,writeFile,save,textButton as btn} from './lism-cdp.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[],body=t=>'document.body.innerText.includes('+JSON.stringify(t)+')';
const el=s=>'document.querySelector('+JSON.stringify(s)+')';
async function go(name,selector){
  await send('Page.navigate',{url:'http://127.0.0.1:4176/lism/demo/'+name});
  await wait(el(selector));await sleep(280);
}
const size=async name=>{
  const [w,sw]=await evaluate('[innerWidth,document.documentElement.scrollWidth]');
  assert.ok(sw<=w,name+' layout '+w+' < '+sw);
  checks.push(name);
};
const change=async(selector,v)=>await evaluate('(()=>{const e='+el(selector)+';Object.getOwnPropertyDescriptor(e instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(String(v))+');e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}));})()');
async function apply(label){
  await click(btn(label));await wait(save+' && !'+save+'.disabled');await sleep(240);
  await click(save);await wait(save+'.disabled && '+save+'.textContent.includes("已保存")');assert.equal(await evaluate('!!document.querySelector("main")?.closest("[inert]")'),false);
  assert.equal(await evaluate('document.querySelector("[role=alert], p.text-accent-text")?.innerText||""'),'');
}
const assign=async i=>{
  const target='[...document.querySelectorAll("main svg[role=img] g")].filter(g=>g.style.cursor==="pointer")['+i+']';
  await wait(target);
  await click(target);await wait(save+' && !'+save+'.disabled');
  await wait(target+'.querySelector(\'rect[stroke-width="6"]\')');
  await click(save);await wait(save+'.disabled && '+save+'.textContent.includes("已保存")');await wait(target+'.querySelector(\'rect[stroke-width="6"]\')');
};
const tab='document.querySelectorAll("main [role=tab]")';
try{
  await send('Emulation.setDeviceMetricsOverride',{width:412,height:915,deviceScaleFactor:1,mobile:true});
  await go('combo','main [role=tab]');await click(tab+'[1]');await wait(btn('应用宏'));
  await change('[data-lism=macro] input','复制');await click(btn('Ctrl'));await change('select[aria-label=输出按键]',6);
  await click(btn('添加按键'));await click(btn('添加等待'));await wait(body('Ctrl + C'));await apply('应用宏');
  await wait(body('复制'));assert.equal(await evaluate(body('没有用于分配')),false);
  await size('macro_create_ctrl_c_delay_and_save');
  await assign(1);await size('bind_macro_on_keymap_and_save');
  await click(tab+'[2]');await wait(btn('应用多次轻点'));await click(btn('添加按键'));await change('select[aria-label=输出按键]',41);
  await click(btn('添加按键'));await apply('应用多次轻点');await wait(body('2 次'));await size('tap_dance_two_actions_save');
  await assign(2);await size('bind_tap_dance_on_keymap_and_save');
  await click(tab+'[1]');await wait(body('Ctrl + C'));await size('macro_survives_tab_change');
  await go('led','[data-lism=led] select');await change('[data-lism=led] select',2);
  await wait(btn('青色'));await click(btn('青色'));await change('[data-lism=led] input',55);await apply('应用设置');
  assert.equal(await evaluate(el('[data-lism=led] input')+'.value'),'55');await size('tinted_led_brightness_save');
  await go('connection','[data-lism=connection]');await wait(body('已连接'));
  await change('input[aria-label="槽位 2 备注"]','工作');await change('select[aria-label="槽位 2 自动换层"]',2);
  await change('[data-lism=connection] label select',6);await apply('应用设置');
  await size('five_slots_alias_preference_and_auto_layer');
  await click(btn('选择'));await wait(btn('确认'));await sleep(400);await click(btn('确认'));await wait(body('已重新读取蓝牙槽位'));
  await size('switch_only_on_explicit_confirmation');
  await click(btn('移除配对'));await wait(btn('继续移除'));await sleep(400);await click(btn('取消'));await sleep(280);
  assert.ok(await evaluate(body('已连接')));await size('cancel_remove_keeps_host');
  await go('device','[data-lism=device]');await wait(body('本次开机电量记录'));
  await change('[data-lism=device] input:nth-of-type(1)',90);await change('[data-lism=device] select',1);
  await apply('应用设置');await wait(body('本次开机电量记录'));await size('power_and_screen_save_with_diagnostics');
  await go('module','[data-lism=cpi]');
  const axisX=el('input[data-axis=x]'),axisY=el('input[data-axis=y]');
  await click(btn('R7 侧置补偿'));await apply('应用');
  await wait(axisY+' && '+axisY+'.value==="1.83"');
  assert.equal(await evaluate(axisX+'.value'),'1');
  assert.ok(await evaluate(el('[data-lism=cpi] input[type=checkbox]')+'.checked'));
  await size('side_mount_preset_x1_y183_without_cpi_change');
  await evaluate(axisX+'.scrollIntoView({block:"center"})');await sleep(250);
  await writeFile('.android-build/side-r8-portrait.png',Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await change('input[data-axis=x]','1.25');await apply('应用');
  assert.deepEqual(await evaluate('['+axisX+'.value,'+axisY+'.value]'),['1.25','1.83']);
  await size('x_only_update_keeps_y');
  await change('input[data-axis=y]','2/3');await apply('应用');
  assert.deepEqual(await evaluate('['+axisX+'.value,'+axisY+'.value]'),['1.25','2/3']);
  await size('independent_y_fraction_save');
  await click(el('[data-lism=cpi] input[type=checkbox]'));
  await change('input[aria-label="硬件 CPI"]',1520);await apply('应用 CPI');await wait(body('回读 1520 CPI'));await size('physical_cpi_readback_in_demo');
  assert.deepEqual(await evaluate('['+axisX+'.value,'+axisY+'.value]'),['1.25','2/3']);
  await size('cpi_change_keeps_independent_xy');
  await send('Emulation.setDeviceMetricsOverride',{width:915,height:412,deviceScaleFactor:1,mobile:true});
  await sleep(300);await size('landscape_advanced_controls');
  await writeFile('.android-build/advanced-r8-ui-checks.json',JSON.stringify({passed:true,checks,hardware_tested:false},null,2)+'\n');
  console.log(checks);
}catch(e){
  console.log(checks);console.log((await evaluate('document.body.innerText')).slice(0,410),await evaluate('[...document.querySelectorAll("p.text-accent-text")].map(e=>e.innerText)'));throw e;
}finally{ws.close();}
