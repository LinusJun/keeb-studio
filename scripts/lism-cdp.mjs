/** Local-only regression against a separate headless Chrome profile (CDP 9326). */
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';

const targets = await (await fetch('http://127.0.0.1:9326/json/list')).json();
const target = targets.find(t => t.type === 'page' && (t.url === 'about:blank' || t.url.startsWith('http://127.0.0.1:4176/')));
assert.ok(target, 'Start an isolated test Chrome profile and localhost:4176 server first');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let id = 0;
const pending = new Map();
ws.onmessage = e => {
  const r = JSON.parse(e.data), p = pending.get(r.id);
  if (!p) return;
  pending.delete(r.id); clearTimeout(p.timeout);
  r.error ? p.reject(Error(r.error.message)) : p.resolve(r.result);
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timeout = setTimeout(() => { pending.delete(n); reject(Error('CDP timeout: ' + method)); }, 15000);
  pending.set(n, {resolve, reject, timeout}); ws.send(JSON.stringify({id:n, method, params}));
});
const evaluate = async expression => {
  const r = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const wait = async expression => {
  const start = Date.now();
  while (Date.now() - start < 15000) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await new Promise(r => setTimeout(r, 100));
  }
  throw Error('Timed out: ' + expression);
};
const click = async expression => {
  // Ready-only actions must wait for the snapshot to finish loading.
  await wait('(()=>{const e='+expression+';return !!e && !e.closest("[inert]");})()');
  const point = await evaluate(`(()=>{const e=${expression};if(!e)throw Error('Missing target');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await send('Input.dispatchMouseEvent', {type:'mousePressed', button:'left', clickCount:1, ...point});
  await send('Input.dispatchMouseEvent', {type:'mouseReleased', button:'left', clickCount:1, ...point});
};
const input = 'document.querySelector("input[data-axis=x]")';
const save = 'document.querySelector("button[title=保存到键盘]")';
const textButton = text => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)})`;
export {send,evaluate,wait,click,ws,assert,writeFile,save,input,textButton};
