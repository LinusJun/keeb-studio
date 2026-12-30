import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('browser discovery can select ZMK firmware advertising Battery without the custom Studio UUID',async()=>{
 const device={name:'ZMK keyboard'};let request;
 const context={navigator:{bluetooth:{requestDevice:async options=>{request=options;return device;}}},setTimeout,clearTimeout};
 // Avoid loading the bundled browser-only Studio client for a picker test.
 const code=fs.readFileSync(new URL('../packages/zmk/browser-session.mjs',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
 vm.runInNewContext(code,context);
 const selected=await context.selectTarget('ble');
 assert.equal(selected.device,device);
 assert.ok(request.filters.some(filter=>filter.services?.includes('battery_service')));
 assert.ok(request.filters.some(filter=>filter.services?.includes('00000000-0196-6107-c967-c5cfb1c2482a')));
 assert.deepEqual(Array.from(request.optionalServices),['00000000-0196-6107-c967-c5cfb1c2482a']);
});

function fixtures({navigator={},createStudioSession=async t=>t}={}){
 const src=fs.readFileSync(new URL('../packages/zmk/browser-session.mjs',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
 const c={navigator,setTimeout,clearTimeout,AbortController,ReadableStream,WritableStream,createStudioSession};
 vm.runInNewContext(src,c);return c;
}
test('name plus service and all BLE paths preserve explicit Studio service, known device never scans',async()=>{
 const calls=[],device={name:'LisM Home'};
 const c=fixtures({navigator:{bluetooth:{requestDevice:async opts=>{calls.push(opts);return device;}}}});
 for(const m of ['standard','name','all',{device}])assert.equal((await c.selectTarget('ble',m)).device,device);
 assert.equal(calls.length,3);
 assert.ok(calls[0].filters.every(x=>x.services?.length&&!x.namePrefix));
 assert.ok(calls[1].filters.every(x=>x.namePrefix && x.services?.length));
 assert.equal(calls[2].acceptAllDevices,true);
 assert.equal(calls[2].filters,undefined);
 for (const opts of calls)assert.deepEqual(Array.from(opts.optionalServices),['00000000-0196-6107-c967-c5cfb1c2482a']);
});
test('USB requests only LisM IDs, activates Studio routing, drops DTR before close without a mobile session flag',async()=>{
 let opts;const ops=[];
 const port={open:async config=>ops.push(config.baudRate),setSignals:async s=>ops.push(s.dataTerminalReady),close:async()=>ops.push('closed')};
 const c=fixtures({navigator:{serial:{requestPort:async q=>{opts=q;return port;}}}});
 const session=await c.openBrowserSession(await c.selectTarget('usb'));
 assert.deepEqual(JSON.parse(JSON.stringify(opts)),{filters:[{usbVendorId:0x1d50,usbProductId:0x615e}]});
 assert.equal(session.androidUsbHandshake,undefined);
 await Promise.all([session.close(),session.close()]);
 assert.deepEqual(ops,[230400,true,false,'closed']);
});
test('a failed USB handshake drops DTR, including lock cleanup and setup errors; a busy port is left alone',async()=>{
 for(const at of ['open','dtr','rpc']){
  const ops=[];
  const port={open:async()=>{if(at==='open')throw Error('busy');},setSignals:async s=>{ops.push(s.dataTerminalReady);if(at==='dtr'&&s.dataTerminalReady)throw Error('dtr');},close:async()=>ops.push('closed')};
  const c=fixtures({createStudioSession:async t=>{await t.close();throw Error('rpc');}});
  await assert.rejects(c.openBrowserSession({kind:'usb',port}),/busy|dtr|rpc/);
  assert.deepEqual(ops,at==='open'?[]:[true,false,'closed']);
 }
});
test('a device without Studio GATT is rejected visibly, before any RPC',async()=>{
 let calls=0;
 const device=new EventTarget();
 device.gatt={connected:false,async connect(){this.connected=true;},async getPrimaryService(){throw new DOMException('missing','NotFoundError');},
  disconnect(){this.connected=false;device.dispatchEvent(new Event('gattserverdisconnected'));}};
 const c=fixtures({createStudioSession:async()=>{calls++;}});
 await assert.rejects(c.openBrowserSession({kind:'ble',device}),/Studio 配置服务/);
 assert.equal(calls,0);assert.equal(device.gatt.connected,false);
});

test('macOS unsupported aliases fail during connect and leave the remembered list before any Studio request',async()=>{
 let called=0;
 const c=fixtures({createStudioSession:async()=>{called++;}});
 const device={id:'classic-alias',gatt:{connected:false,disconnect(){},connect:async()=>{throw new DOMException('Unsupported device.','NetworkError');}}};
 const log=[];
 assert.equal(c.canReconnect(device),true);
 await assert.rejects(c.openBrowserSession({kind:'ble',device},{diagnostics:e=>log.push(e)}),/GATT/);
 assert.equal(c.canReconnect(device),false);assert.equal(called,0);
 assert.equal(log.at(-1).stage,'建立 GATT 连接');
 assert.match(log.at(-1).message,/NetworkError.*Unsupported device/);
 assert.equal(c.canReconnect({id:'good'}),true);
});
