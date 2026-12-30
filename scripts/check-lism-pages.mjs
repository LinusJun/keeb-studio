/** Exercise the local LisM demo in the dedicated development Chrome profile only. */
import {mkdtemp, readdir, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {send,evaluate,wait,click,ws,assert,writeFile,save,input,textButton} from './lism-cdp.mjs';
const root='http://127.0.0.1:4176/lism/demo/';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[];
const ok=name=>{checks.push(name);console.log('OK',name);};
const go=async(name,ready)=>{
  await send('Page.navigate',{url:root+name});
  await wait('location.pathname.endsWith("/'+name+'") && document.querySelector("main") && ('+ready+')');
  await sleep(350);
  const width=await evaluate('[innerWidth,document.documentElement.scrollWidth]');
  assert.ok(width[1]<=width[0],name+' layout '+width);
};
const btn=t=>textButton(t);
const body=t=>'document.body.innerText.includes('+JSON.stringify(t)+')';
const rows='[...document.querySelectorAll("main button")].filter(b=>b.innerText.includes("→"))';
const checked='[...document.querySelectorAll("main [role=checkbox]")].find(x=>x.closest("label")?.innerText.includes("启用此组合键"))';
const readySave=save+' && !'+save+'.disabled';
const saveNow=async()=>{await wait(readySave);await click(save);await wait(save+'.disabled && '+save+'.textContent.includes("已保存")');await sleep(500);};
const discard=async()=>{
  await click('document.querySelector("button[aria-label=查看或放弃更改]")');
  await wait('document.querySelector("[role=menuitem]")');
  await click('[...document.querySelectorAll("[role=menuitem]")].find(e=>e.textContent.includes("放弃"))');
  await wait(save+'.disabled');await sleep(400);
};
const folder=await mkdtemp(join(tmpdir(),'lism-ui-pages-'));
async function file(ext) {
  for(let i=0;i<70;i++){
    const name=(await readdir(folder)).find(n=>n.endsWith(ext));
    if(name)return join(folder,name);await sleep(100);
  }
  throw Error('No download '+ext);
}
const navKey='[...document.querySelectorAll("main button")].filter(b=>b.textContent.trim()==="键位")';
try {
  await send('Emulation.setDeviceMetricsOverride',{width:412,height:915,deviceScaleFactor:1,mobile:true});
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
  await go('timing',btn('设置组合键'));
  assert.ok(await evaluate(body('220 ms')+' && '+body('200 ms')+' && '+body('5–2000 ms')));
  await click(btn('设置组合键')); await wait(rows+'.length===23');ok('timing_per_combo_link_and_both_hold_taps');
  await go('combo',rows+'.length===23');ok('direct_combo_load_23_slots');
  await click(rows+'[0]');await wait(checked);
  assert.equal(await evaluate(checked+'.getAttribute("aria-checked")'),'true');
  await click(checked);await wait(body('已停用'));await saveNow();
  await wait(body('已停用'));assert.ok(await evaluate(body('剩余 9 个')));
  ok('disabled_keeps_slot_through_save');
  await click(rows+'[0]');await wait(checked);
  await click(checked);await wait(readySave);await discard();
  await wait(body('已停用'));ok('discard_restores_disabled_combo');
  const tabs='document.querySelectorAll("main [role=tab]")';
  await click(tabs+'[1]');await wait(body('应用宏'));
  await click(tabs+'[2]');await wait(body('应用多次轻点'));
  ok('macro_and_tap_dance_capabilities_are_explicit');
  await go('module',navKey+'.length===4');
  const off='[...document.querySelectorAll("main [role=radio]")].find(b=>b.textContent.includes("关闭"))';
  await click(off);await wait(readySave);
  await evaluate('(()=>{const e='+input+';Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"4");e.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await click(btn('应用'));await sleep(650);
  await wait(input+' && '+input+'.value==="4" && '+readySave);
  assert.equal(await evaluate(off+'.getAttribute("aria-checked")'),'true');
  await saveNow();await wait(navKey+'.length===3');
  assert.equal(await evaluate(input+'.value'),'4'); assert.equal(await evaluate(off+'.getAttribute("aria-checked")'),'true');
  assert.equal(await evaluate(save+'.disabled'),true);
  ok('module_choice_survives_pointer_reload_and_shared_save');
  for(const name of ['JP19','CirclePad']){
    await go('module',navKey+'.length===4');
    const link='[...document.querySelectorAll("main button[aria-label]")].find(x=>x.ariaLabel.includes("'+name+'")&&x.ariaLabel.endsWith("键位"))';
    await wait(link);await click(link);await wait(body('所选按键')+' && '+body(name)+' && '+body('向上'));
    assert.ok(await evaluate(body('向左')+' && '+body('向右')+' && '+body('向下')));
    ok('home_'+name+'_key_editor');
  }
  await go('connection',body('主机配对')); ok('configuration_transport_separate_from_hid');
  await go('led',body('指示灯模式'));ok('led_controls_available');
  await go('appearance',body('应用语言'));ok('appearance_is_local');
  await go('device',btn('刷新状态'));await click(btn('刷新状态'));await wait(body('当前修订号')+' && '+body('Home 演示'));
  await click(btn('备份与恢复'));await wait(btn('导出完整配置'));ok('device_status_and_backup_link');
  await go('backup',btn('导出完整配置'));
  await wait(btn('导出完整配置')+' && !'+btn('导出完整配置')+'.disabled');
  await click(btn('导出完整配置'));
  const path=await file('.json'), config=JSON.parse(await readFile(path,'utf8'));
  assert.equal(config.format,'linus-lism-demo');assert.equal(config.model.length,10592);
  ok('complete_demo_json_export');
  await wait('!document.querySelector("input[type=file]").disabled');
  const {root:doc}=await send('DOM.getDocument');
  const {nodeId}=await send('DOM.querySelector',{nodeId:doc.nodeId,selector:'input[type=file]'});
  await send('DOM.setFileInputFiles',{nodeId,files:[path]});
  await wait(btn('应用配置'));await click(btn('应用配置'));await wait(body('已应用备份'));ok('restore_requires_confirmation');
  await click(btn('SVG'));await click(btn('导出'));const svg=await readFile(await file('.svg'),'utf8');
  assert.ok(svg.includes('Base') && svg.includes('Game') && svg.length>3000);ok('all_layers_svg_download');
  await click(btn('当前层'));await click(btn('PNG'));await click(btn('导出'));
  const png=await readFile(await file('.png'));assert.equal(png.subarray(1,4).toString(),'PNG');ok('active_layer_png_download');
  await send('Emulation.setDeviceMetricsOverride',{width:915,height:412,deviceScaleFactor:1,mobile:true});
  await go('combo',rows+'.length===23');ok('landscape_combo_fits_viewport');
  await writeFile('.android-build/pages-r8-ui-checks.json',JSON.stringify({passed:true,checks,engine:'isolated desktop Chrome CDP',hardware_tested:false},null,2)+'\n');
}catch(e){console.error(await evaluate('[location.pathname, document.body.innerText.slice(-345)]'));throw e;}
finally{await send('Browser.setDownloadBehavior',{behavior:'default'});ws.close();}
