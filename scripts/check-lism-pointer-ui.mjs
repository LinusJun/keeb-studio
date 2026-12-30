import {send,evaluate,wait,click,ws,assert,writeFile,save,input,textButton} from './lism-cdp.mjs';
const change = async number => {
  await evaluate(`(()=>{const e=${input};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(String(number))});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await click(textButton('应用'));
  await wait(`${save} && !${save}.disabled`);
};
const checks = [];
try {
  await send('Emulation.setDeviceMetricsOverride', {width:412,height:915,deviceScaleFactor:1,mobile:true});
  await send('Page.navigate', {url:'http://127.0.0.1:4176/lism/demo/module'});
  await wait(input+' && !'+input+'.closest("[inert]")');
  assert.equal(await evaluate(`${input}.value`), '1');
  assert.equal(await evaluate(`${save}.disabled`), true);
  checks.push('demo_defaults_and_clean_save_state');

  await change(3);
  assert.equal(await evaluate(`${input}.value`), '3');
  checks.push('pointer_only_apply_enables_top_save');
  await click(save);
  await wait(`${save}.disabled && ${save}.textContent.includes('已保存')`);
  checks.push('pointer_only_save_clears_dirty');

  await click(`[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='键位').at(-1)`);
  await wait(`${input} && document.body.textContent.includes('所选按键')`);
  assert.equal(await evaluate(`${input}.value`), '3');
  assert.equal(await evaluate(`document.body.textContent.includes('此固件无法修改轨迹球设置')`), false);
  assert.equal(await evaluate(`document.body.textContent.includes('演示设置：')`), true);
  checks.push('trackball_tile_uses_same_control_without_false_unsupported_message');

  await change(5);
  await click('document.querySelector("button[aria-label=查看或放弃更改]")');
  await wait('document.querySelector("[role=menuitem]")');
  await click(`[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.includes('放弃'))`);
  await wait(`${input} && ${input}.value==='3' && ${save}.disabled`);
  checks.push('top_discard_refreshes_open_trackball_form');

  await evaluate(`${input}.scrollIntoView({block:'center'})`);
  const png = await send('Page.captureScreenshot', {format:'png'});
  await writeFile('.android-build/pointer-r8-portrait.png', Buffer.from(png.data,'base64'));
  const width = await evaluate('({viewport:innerWidth,scroll:document.documentElement.scrollWidth})');
  assert.ok(width.scroll <= width.viewport, JSON.stringify(width));
  checks.push('portrait_form_has_no_horizontal_page_overflow');

  await send('Emulation.setDeviceMetricsOverride', {width:915,height:412,deviceScaleFactor:1,mobile:true});
  await wait(input);
  assert.equal(await evaluate(`${input}.value`), '3');
  checks.push('landscape_resize_preserves_applied_value');
  await send('Page.navigate', {url:'http://127.0.0.1:4176/lism/demo/module'});
  await wait(input);
  assert.equal(await evaluate(`${input}.value`), '1');
  checks.push('new_demo_session_resets_without_writing_device');
  const result = {passed:true, engine:'isolated desktop Chrome CDP', mobile_device_tested:false, checks};
  await writeFile('.android-build/pointer-r8-ui-checks.json', JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result,null,2));
} finally { ws.close(); }
