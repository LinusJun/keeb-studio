// The local Mac app can use CoreBluetooth for a keyboard already connected
// as system HID. No Bluetooth addresses, pairing credentials or USB grants.
const START=0xab, END=0xad, ESC=0xac;
export async function openMacTransport(abortController,diagnostics){
 if(!document.querySelector('meta[name="lism-corebluetooth"]') ||
    location.hostname!=='localhost' || location.protocol!=='http:' || window.top!==window)
   throw Error('请使用 LisM Studio 的 Mac 本地页面');
 const auth=await fetch('/_lism/session',{method:'POST',headers:{'X-LisM-Client':'studio-mac-1'},
   redirect:'error',cache:'no-store',signal:AbortSignal.any([abortController.signal,AbortSignal.timeout(4000)])});
 if(auth.status===409)throw Error('请先断开其他页面的 Mac 蓝牙配置连接');
 if(!auth.ok)throw Error('请重新打开 LisM Studio 本地页面');
 const ticket=await auth.text();
 if(!/^lism\.[a-zA-Z0-9_-]{43}$/.test(ticket))throw Error('本地连接凭据无效，请重新打开 LisM Studio');
 abortController.signal.throwIfAborted();
 const ws=new WebSocket('ws://'+location.host+'/_lism/ble',ticket);
 ws.binaryType='arraybuffer';
 let input,ack,opened=false,closed=false,escaped=false,frame=[];
 let accept,decline;
 const ready=new Promise((yes,no)=>{accept=yes;decline=no;});
 const readable=new ReadableStream({start(c){input=c;}});
 const timeout=setTimeout(()=>finish(Error('Mac 蓝牙授权或连接超时，请重新连接')),55000);
 const terminated=new Promise(resolve=>ws.addEventListener('close',()=>resolve(),{once:true}));
 function finish(reason){
   if(closed)return;closed=true;
   clearTimeout(timeout);window.removeEventListener('pagehide',leave);abortController.signal.removeEventListener('abort',leave);
   if(!opened)decline(reason??Error('Mac 蓝牙未连接'));
   if(ack){ack.reject(reason??Error('Mac 蓝牙连接已关闭'));ack=undefined;}
   if(reason)diagnostics?.({phase:'mac-end',message:reason.message});
   try{input.close();}catch{}
   ws.close();
 }
 function leave(){finish();}
 window.addEventListener('pagehide',leave);
 abortController.signal.addEventListener('abort',leave,{once:true});
 ws.onclose=()=>finish(Error('Mac 蓝牙会话已关闭，请重新连接'));
 ws.onerror=()=>finish(Error('无法打开本地蓝牙会话，请确认 LisM Studio 正在运行'));
 ws.onmessage=event=>{
   if(closed)return;
   try{
     if(event.data instanceof ArrayBuffer && opened){input.enqueue(new Uint8Array(event.data));return;}
     const msg=JSON.parse(event.data);
     if(msg.error)finish(Error(msg.error));
     else if(msg.ready && !opened){opened=true;clearTimeout(timeout);accept();}
     else if(msg.ack && ack){const current=ack;ack=undefined;current.resolve();}
     else finish(Error('收到意外的蓝牙回执'));
   }catch{finish(Error('Mac 蓝牙回执无效'));}
 };
 await ready;
 // ZMK emits framing delimiters and escaped byte runs in separate writes.
 // Coalesce exactly one frame. The adapter serializes ATT writes with response.
 const writable=new WritableStream({async write(bytes){
   for(const byte of bytes){
     if(closed)throw Error('Mac 蓝牙已断开');
     if(!frame.length&&byte!==START)throw Error('Studio 帧起始错误');
     frame.push(byte);
     if(frame.length>4096)throw Error('Studio 帧过长');
     if(escaped){escaped=false;continue;}
     if(byte===ESC){escaped=true;continue;}
     if(byte!==END)continue;
     const data=Uint8Array.from(frame);frame=[];
     await new Promise((resolve,reject)=>{ack={resolve,reject};ws.send(data);});
   }
 }});
 async function close(){finish();await Promise.race([terminated,new Promise(resolve=>setTimeout(resolve,1300))]);}
 return {label:'LisM',readable,writable,abortController,diagnostics,close};
}
