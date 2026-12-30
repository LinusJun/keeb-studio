import {createStudioSession} from './studio-session.mjs';
import {openMacTransport} from './mac-connected.mjs';
// A macOS keyboard alias may point to a non-GATT object. Don't offer that
// failed object for one-click reconnection during this page's lifetime.
const unsupportedIds=new Set();
export function canReconnect(device){return !unsupportedIds.has(device.id);}
const SERVICE='00000000-0196-6107-c967-c5cfb1c2482a',CHAR='00000001-0196-6107-c967-c5cfb1c2482a';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function deadline(promise,ms=8000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error("通信超时")),ms))]);}finally{clearTimeout(timer);}}
// Keep chooser calls synchronous with the click. The browser prompts the user
// even for "all", and still grants only the selected device's Studio service.
export async function selectTarget(kind, discovery='standard'){
 if(kind==='usb'){
   const filters=[{usbVendorId:0x1d50,usbProductId:0x615e}];
   return {kind,port:await navigator.serial.requestPort({filters})};
 }
 if(kind!=='ble')throw Error("连接方式无效");
 if(discovery==='mac')return {kind:'mac-ble',controller:new AbortController()};
 if(typeof discovery==='object' && discovery?.device)return {kind,device:discovery.device};
 const services=[{services:[SERVICE]},{services:['battery_service']}];
 const criteria=discovery==='all'?{acceptAllDevices:true}:{
   filters:discovery==='name'?['LisM','LISM','lism'].flatMap(namePrefix=>services.map(filter=>({...filter,namePrefix}))):services};
 return {kind,device:await navigator.bluetooth.requestDevice({...criteria,optionalServices:[SERVICE]})};
}
async function closeStudioPort(port){
 // The receiver checks DTR even if a Chrome stream still owns a reader.
 try{await port.setSignals({dataTerminalReady:false});}catch{/* cable removed */}
 for(let attempt=0;;attempt++){
   try{await port.close();return;}catch(error){
     if(port.readable===null&&port.writable===null)return;
     if(attempt>=60)throw error;
     await wait(50);
   }
 }
}
/** `diagnostics` receives each step (Bluetooth connect, services, Studio RPCs) with timings. */
export async function openBrowserSession(target,{diagnostics}={}){
 const step=(message,extra={})=>{try{diagnostics?.({phase:'transport',message,...extra});}catch{}};
 const abortController=target.controller??new AbortController();let port,char,device,onValue,onLost;
 let transport,usbOpen=false,closing,stage='选择设备';
 if(target.kind==='mac-ble'){
   step('正在通过 Mac 查询已连接的 LisM');
   const native=await openMacTransport(abortController,diagnostics);
   try{
     const session=await createStudioSession(native);
     if(!session.find('linus__lism_v1')){
       await session.close();
       throw Error("未确认 LisM 固件身份，已关闭连接");
     }
     return session;
   }catch(error){abortController.abort();await native.close().catch(()=>{});throw error;}
 }
 try{
 if(target.kind==='ble'){
   device=target.device;step("正在连接蓝牙");
   if(!device?.gatt)throw Error("无法使用蓝牙服务，请检查浏览器的蓝牙权限");
   stage='建立 GATT 连接';
   await deadline(device.gatt.connect(),12000);step("蓝牙已连接");
   try{
     stage='查找 Studio 服务';
     const service=await deadline(device.gatt.getPrimaryService(SERVICE));
     stage='查找配置通道';
     char=await deadline(service.getCharacteristic(CHAR));
   }catch(error){
     if(error?.name==='NotFoundError')throw Error("所选设备未提供 Studio 配置服务，请选择 LisM 接收器");
     throw error;
   }
   let input;
   const readable=new ReadableStream({start(controller){input=controller;}});
   onValue=event=>{const v=event.target.value;if(v)input.enqueue(new Uint8Array(v.buffer,v.byteOffset,v.byteLength).slice());};
   onLost=()=>{try{input.close();}catch{}};
   device.addEventListener('gattserverdisconnected',onLost);char.addEventListener('characteristicvaluechanged',onValue);
   stage='订阅配置回执';
   await deadline(char.startNotifications());step("Studio 服务已就绪");
   transport={label:device.name,readable,writable:new WritableStream({async write(bytes){
     if(char.properties.writeWithoutResponse)return char.writeValueWithoutResponse(bytes);
     for(let i=0;i<bytes.length;i+=20)await char.writeValueWithResponse(bytes.slice(i,i+20));
   }}),abortController,diagnostics};
 }else{
   port=target.port;
   await port.open({baudRate:230400});usbOpen=true;
   await port.setSignals({dataTerminalReady:true});
   step("正在确认 USB 配置串口");
   // R28 samples line coding / DTR every 50 ms. Allow the Studio endpoint
   // to switch before the first read. Browser sessions still require unlock.
   await wait(150);
   transport={label:'USB',readable:port.readable,writable:port.writable,abortController,diagnostics};
 }
 }catch(error){
   await close().catch(()=>{});
   if(device){
     step(stage+' · '+error.name+' · '+error.message,{action:'gatt-failed',stage});
     if(stage==='建立 GATT 连接' && /unsupported device/i.test(error.message)){
       if(device.id)unsupportedIds.add(device.id);
       const onMac=typeof document!=='undefined' && document.querySelector('meta[name="lism-corebluetooth"]');
       throw Error(onMac?'Chrome 无法通过这个条目建立 GATT 连接。请点击“Mac 蓝牙直连”，无需重新配对。':
         'Chrome 无法通过这个条目建立 GATT 连接。请重新选择带配置服务的 LisM，或使用 USB。');
     }
     throw Error(stage+'失败，'+error.message);
   }
   if(error?.name==='NotFoundError'||error?.name==='AbortError')throw Error(error.message||"设备连接已中断");
   throw error;
 }
 function close(){return closing??=release();}
 async function release(){
   if(char && onValue)char.removeEventListener('characteristicvaluechanged',onValue);
   if(device && onLost)device.removeEventListener('gattserverdisconnected',onLost);
   if(device?.gatt && !device.gatt.connected){device.gatt.disconnect();}
   else if(device?.gatt.connected){let done;const ended=new Promise(resolve=>done=resolve);device.addEventListener('gattserverdisconnected',done,{once:true});device.gatt.disconnect();try{await deadline(ended,3000);}finally{device.removeEventListener('gattserverdisconnected',done);}}
   if(usbOpen)await closeStudioPort(port);
 }
 transport.close=close;
 try{return await createStudioSession(transport);}
 catch(error){abortController.abort();await close().catch(()=>{});throw error;}
}
