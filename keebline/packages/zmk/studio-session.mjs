import {create_rpc_connection} from '@zmkfirmware/zmk-studio-ts-client';
class ReplyTimeout extends Error {}
// A LisM request has a 20-byte header. Never infer replay safety from the
// transport or the protobuf call name alone: that path also installs firmware.
const usbReads=new Set([0,1,8,11,12,15,17,19,21,23,28,30]);
function usbPolicy(request,sub){
 if(Object.keys(request).length!==1)return;
 if(request.core?.getLockState===true && Object.keys(request.core).length===1)return 'read';
 if(request.keymap && Object.keys(request.keymap).length===1 &&
    (request.keymap.getKeymap===true || request.keymap.getPhysicalLayouts===true))return 'read';
 if(request.behaviors && Object.keys(request.behaviors).length===1 &&
    (request.behaviors.listAllBehaviors===true || request.behaviors.getBehaviorDetails))return 'read';
 const call=request.custom?.call,b=call?.payload;
 if(!sub || call?.subsystemIndex!==sub.index || Object.keys(request.custom).length!==1 ||
    !(b instanceof Uint8Array) || b.length!==20 || b[1]!==1 || b[2] || b[3])return;
 if(usbReads.has(b[0]))return 'read';
 // START resets the capture, POLL consumes samples, STOP releases the token.
 // Never replay them. Lost data invalidates this measurement only.
 if(b[0]>=25 && b[0]<=27)return 'capture';
}
async function deadline(promise,ms=8000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(new ReplyTimeout("通信超时")),ms))]);}finally{clearTimeout(timer);}}
/** transport: label, readable, writable, abortController, async close(). */
export async function createStudioSession(transport){
 const {abortController}=transport,closedListeners=new Set(),lockListeners=new Set(),listeners=new Map(),foreignListeners=new Set();let closing=false,closingPromise,requestId=0;
 const connection=create_rpc_connection(transport,{signal:abortController.signal});
 // Responses are matched by their wire request id, not taken in order (call_rpc): over BLE every app with a Studio
 // connection to the keyboard gets every response, so another app's answer must not fail or answer ours. The ids start
 // at a random number, so two apps (both counting from 0) do not use the same ones. An answer to no request of ours
 // means another app is talking to the keyboard: onForeign tells the app (Keymap Viewer then steps aside).
 let wireId=Math.floor(Math.random()*0x7fff0000)>>>0,queue=Promise.resolve();
 const expired=new Set();
 const pending=new Map(),responses=connection.request_response_readable.getReader();
 abortController.signal.addEventListener('abort',()=>{for(const resolve of pending.values())resolve(null);pending.clear();},{once:true});
 void(async()=>{try{while(true){const {done,value}=await responses.read();if(done)break;
   // Official ZMK answers a request for a subsystem it does not have (custom.listCustomSubsystems) with RPC_NOT_FOUND
   // and no request id (app/src/studio/rpc.c handle_request returns before it copies the id). We send one request at a
   // time, so such an error answers the request that is waiting.
   let id=value?.requestId;if(!pending.has(id)&&!id&&value?.meta&&pending.size===1)id=pending.keys().next().value;
   // A late result belongs to an expired read. It cannot complete a later request.
   if(expired.has(id))continue;
   const answer=pending.get(id);
   if(answer){pending.delete(id);answer(value);}
   else{diagnostic("收到其他应用的响应",{level:'warn',action:'rpc-foreign'});for(const listener of foreignListeners)try{listener();}catch{}}
 }}catch{}finally{responses.releaseLock();for(const answer of pending.values())answer(null);pending.clear();}})();
 // One request at a time, as call_rpc did (the firmware answers in order; the readers are simpler).
 function callRpc(request,ms){
  const run=async()=>{
   if(closing||abortController.signal.aborted)throw Error("配置连接已关闭");
   const id=wireId=(wireId+1)>>>0,answered=new Promise(resolve=>pending.set(id,resolve)),writer=connection.request_writable.getWriter();
   try{
     try{await writer.write({...request,requestId:id});}finally{writer.releaseLock();}
     const value=await deadline(answered,ms);if(!value)throw Error("没有收到响应");
     if(value.meta?.noResponse)throw Error("没有收到响应");if(value.meta?.simpleError!==undefined)throw Error(`键盘返回错误（${value.meta.simpleError}）`);return value;}
   catch(error){
     if(error instanceof ReplyTimeout){
       expired.add(id);
       if(expired.size>128)expired.delete(expired.values().next().value);
       transport.resetUsbReply?.();
     }
     throw error;
   }
   finally{pending.delete(id);}
  };
  const result=queue.then(run,run);queue=result.catch(()=>{});return result;
 }
 async function close(){if(closingPromise)return closingPromise;closing=true;closingPromise=(async()=>{abortController.abort();await transport.close();})();return closingPromise;}
 // Discovery uses a separate retry budget. Every attempt gets a fresh wire ID.
 // A timeout on a mutation, BEGIN, or OTA remains terminal and is never replayed.
 async function rpc(request,options={}){return send(request,false,options);}
 async function discover(request){return send(request,transport.androidUsbHandshake===true);}
 async function send(request,opening,options={}){
  const group=Object.keys(request||{})[0]||'unknown',method=Object.keys(request?.[group]||{})[0]||'unknown',id=++requestId,began=Date.now(),label=`${group}.${method}`;
  const policy=!opening && transport.androidUsbHandshake===true ?
    usbPolicy(request,subsystems.get('linus__lism_v1')):undefined;
  const waits=opening?[1000,1800,3200]:policy==='read'?[1600,4800]:policy==='capture'?[1500]:[options.timeoutMs??8000];
  try{
   for(let i=0;i<waits.length;i++){
    diagnostic("正在发送 Studio 请求",{level:'debug',action:'rpc-start',request:label,requestId:id,attempt:i+1,timeoutMs:waits[i]});
    try{
     const response=await callRpc(request,waits[i]);
     diagnostic("已收到 Studio 响应",{level:'debug',action:'rpc-complete',request:label,requestId:id,elapsedMs:Date.now()-began});
     return response;
    }catch(error){
     if(!(error instanceof ReplyTimeout)||closing||abortController.signal.aborted||i+1===waits.length)throw error;
    }
   }
  }
  catch(error){
   diagnostic(String(error.message||error),{level:'error',action:'rpc-failed',request:label,requestId:id,elapsedMs:Date.now()-began,code:String(error.message||error).includes("超时")?'RPC_TIMEOUT':'RPC_FAILED'});
   if(error instanceof ReplyTimeout && policy==='capture'){
     throw Object.assign(Error("USB 校准回复超时，请重新测量。未写入校正值。"),{code:'CAPTURE_TIMEOUT'});
   }
   if(!closing&&!options.keepOpen&&String(error.message||error).includes("超时")){
     if(transport.androidUsbHandshake && !opening)
       diagnostic(policy==='read'?"USB 读取重试后仍无响应，请重新连接":"USB 操作未收到确认，请重新连接并核对结果",{action:'usb-unresponsive'});
     try{await close();}catch(cleanup){diagnostic(String(cleanup.message||cleanup),{level:'error',action:'rpc-cleanup-failed',request:label,requestId:id});}finally{for(const listener of closedListeners)listener();}
   }
   throw error;
  }
 }
 const reader=connection.notification_readable.getReader();
 void(async()=>{try{while(true){const {done,value}=await reader.read();if(done)break;
   if(value.core?.lockStateChanged!==undefined)for(const listener of lockListeners)listener(value.core.lockStateChanged===1);
   const n=value.custom?.customNotification;if(n)for(const listener of listeners.get(n.subsystemIndex)||[])listener(n.payload);
 }}catch{}finally{reader.releaseLock();if(!closing)for(const listener of closedListeners)listener();}})();
 const subsystems=new Map();
 const result={name:transport.label,rpc,find:id=>subsystems.get(id),
   async custom(id,codec,request,options={}){const sub=subsystems.get(id);if(!sub)throw Error("不支持此通知功能");const response=await rpc({custom:{call:{subsystemIndex:sub.index,payload:codec.encode(request)}}},options);const payload=response.custom?.call?.payload;if(!payload)throw Error("没有收到响应");return codec.decode(payload);},
   subscribe(id,callback){const sub=subsystems.get(id);if(!sub)throw Error('未対応');let set=listeners.get(sub.index);if(!set)listeners.set(sub.index,set=new Set());set.add(callback);return()=>set.delete(callback);},
   onLock(callback){lockListeners.add(callback);return()=>lockListeners.delete(callback);},
   /** Another app answered on the same Studio connection (BLE): see the note on the ids above. */
   onForeign(callback){foreignListeners.add(callback);return()=>foreignListeners.delete(callback);},onClose(callback){closedListeners.add(callback);return()=>closedListeners.delete(callback);},close};
 const diagnostic=(message,extra={})=>{try{transport.diagnostics?.({phase:'studio',message,...extra});}catch{}};
 try{diagnostic("正在读取 Studio 设备信息");const info=(await discover({core:{getDeviceInfo:true}})).core?.getDeviceInfo;result.name=info?.name||transport.label;
   // The keyboard's own serial (ZMK: the chip's hardware id, also its USB serial): the same keyboard over USB and BLE.
   if(info?.serialNumber?.length)result.serial=Array.from(info.serialNumber.slice(0,32),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
   try{diagnostic("正在确认 Studio 支持的功能");const r=await discover({custom:{listCustomSubsystems:{}}});for(const info of r.custom?.listCustomSubsystems?.subsystems||[])subsystems.set(info.identifier,info);}catch(error){if(closing||abortController.signal.aborted||transport.androidUsbHandshake)throw error;/* Standard Studio has no custom subsystem. */}
   return result;
 }catch(error){diagnostic(String(error.message||error),{level:'error'});try{await close();}catch(cleanup){diagnostic(String(cleanup.message||cleanup),{level:'error',action:'open-cleanup-failed'});}throw error;}
}
