/** Add latency only to the in-memory Home transport in the isolated Chrome test tab.
 * No changes to dist, application source or the APK. No contact with a physical device.
 */
import {send,evaluate,wait,click,ws,assert,writeFile,save,textButton} from './lism-cdp.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const checks=[];
ws.addEventListener('message',async evt=>{
  const {method,params}=JSON.parse(evt.data);
  if(method!=='Fetch.requestPaused')return;
  const {requestId}=params;
  const res=await send('Fetch.getResponseBody',{requestId});
  const js=res.base64Encoded ? Buffer.from(res.body,'base64').toString() : res.body;
  const patched=js.replace(/async custom\(\w+,\w+,(\w+)\)\{/, (sig,bytes)=>sig+
    'window.__mockCalls=(window.__mockCalls||0)+1;'+
    'if('+bytes+'[0]===4){window.__mockWrites=(window.__mockWrites||0)+1;await new Promise(f=>setTimeout(f,550));}'+
    'if('+bytes+'[0]===0 && (window.__statusReads=(window.__statusReads||0)+1)===2)await new Promise(f=>setTimeout(f,1050));');
  assert.notEqual(js,patched);
  await send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/javascript'}],body:Buffer.from(patched).toString('base64')});
});
const typeNum=async(expr,n)=>{
  await wait(expr+' && !'+expr+'.closest("[inert]")');
  await evaluate('(()=>{const e='+expr+';e.focus();e.select();})()');
  await send('Input.insertText',{text:String(n)});
  await wait(expr+'.value==="'+n+'"');
  await evaluate(expr+'.blur()');
};
try{
  await send('Emulation.setDeviceMetricsOverride',{width:412,height:915,deviceScaleFactor:1,mobile:true});
  await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
  await send('Fetch.enable',{patterns:[{urlPattern:'http://127.0.0.1:4176/assets/mock-lism-*.js',requestStage:'Response'}]});
  await send('Page.navigate',{url:'http://127.0.0.1:4176/lism/demo/backup'});
  const load=textButton('载入默认配置'), upload='document.querySelector("input[type=file]")';
  await wait('window.__statusReads>=2 && '+load);
  assert.ok(await evaluate(load+'.disabled && '+upload+'.disabled'));
  await wait('!'+load+'.disabled && !'+upload+'.disabled');
  checks.push('no_import_or_defaults_before_dirty_state_loaded');
  await send('Page.navigate',{url:'http://127.0.0.1:4176/lism/demo/timing'});
  const field='document.querySelector("main fieldset[aria-busy]:has(input[type=number])")', term=field+'.querySelector("input[type=number]")';
  await wait('window.__mockCalls && '+field+' && '+term+'.value==="220"');
  await evaluate(field+'.querySelector("details").open=true');
  const second=field+'.querySelectorAll("input[type=number]")[1]';
  await typeNum(term,238);
  await wait('window.__mockWrites===1 && '+field+'.disabled');
  assert.ok(await evaluate(second+'.matches(":disabled")'));
  await sleep(130);assert.equal(await evaluate('window.__mockWrites'),1);
  await wait('!'+field+'.disabled && '+term+'.value==="238"');
  await typeNum(second,98);
  await wait('window.__mockWrites===2 && '+field+'.disabled');await wait('!'+field+'.disabled');
  assert.equal(await evaluate(term+'.value'),'238');assert.equal(await evaluate(second+'.value'),'98');
  await wait('!'+save+'.disabled');await click(save);await wait(save+'.disabled && '+save+'.textContent.includes("已保存")');
  await sleep(750);
  assert.equal(await evaluate(term+'.value'),'238');assert.equal(await evaluate(second+'.value'),'98');
  checks.push('slow_hold_tap_blocks_other_fields_then_keeps_both_edits_after_save');
  await writeFile('.android-build/latency-r8-ui-checks.json',JSON.stringify({passed:true,checks,simulated_response_ms:550,hardware_tested:false},null,2)+'\n');
  console.log(checks);
}finally{await send('Fetch.disable');await send('Network.setCacheDisabled',{cacheDisabled:false});ws.close();}
