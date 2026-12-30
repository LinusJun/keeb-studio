import {inputCodec} from './protocol.mjs';
const ID='zmk__input_stream';
export async function capabilities(session,onProgress=()=>{}){
 if(session.inputCapabilities)return session.inputCapabilities;
 let result;
 try{result=await session.custom(ID,inputCodec,{getCapabilities:true});}catch{}
 const value=result?.capabilities;
 if(value&&value.version!==2)throw Error("不支持此输入通知协议");
 if(value?.secureRequired&&value.noiseProtocol!=='Noise_IK_25519_ChaChaPoly_SHA256')throw Error("不支持此通知认证方式");
 const cap=value?.version===2?value:{version:1,secureRequired:false};
 // A previously enrolled keyboard never silently falls back to plaintext.
 if(session.security){onProgress({state:'credentials',secure:!!cap.secureRequired,message:"正在检查本机保存的连接信息…"});const saved=await session.security('inspect');if(saved.registered&&!cap.secureRequired)throw Error("已注册键盘的加密已关闭，请检查固件设置");}
 session.inputCapabilities=cap;return cap;
}
export async function registerInputClient(session){
 const cap=await capabilities(session);
 if(!cap.secureRequired||!session.security)throw Error("此连接无法保存输入状态授权");
 const lock=(await session.rpc({core:{getLockState:true}})).core?.getLockState;
 if(lock!==1){const error=Error("首次使用请在键盘上解锁 Studio，随后会自动完成准备。");error.code='INPUT_REGISTRATION_REQUIRED';throw error;}
 const prepared=await session.security('enroll-prepare');
 const response=await session.custom(ID,inputCodec,{registerClient:{publicKey:prepared.data}});
 if(!response.registration)throw Error(response.error?.message||"无法注册");
 await session.security('enroll-commit',response.registration.devicePublicKey);
}
export async function revokeInputClient(session,all=false){
 const cap=await capabilities(session);
 if(!cap.secureRequired||!session.security)throw Error("此连接无法管理输入状态授权");
 const prepared=all?{data:[]}:await session.security('enroll-prepare');
 const response=await session.custom(ID,inputCodec,{revokeClient:{publicKey:prepared.data,all}});
 if(!response.ok)throw Error(response.error?.message||"取消注册前请解锁 Studio");
 await session.security('forget');
}
export async function openInputV2(session,{onEvent,keyEvents,passive=false,layers=true,autoRegister=false,onProgress=()=>{},diagnostics=()=>{}}){
 const cap=await capabilities(session,onProgress);if(cap.version!==2)return null;
 let secure=!!cap.secureRequired,closed=false,serial=Promise.resolve(),epoch=null,sequence=0,subscribed=false,resyncing=false,lastDiagnostic=0;
 const queue=fn=>{const task=serial.then(fn);serial=task.catch(()=>{});return task;};
 if(secure){
  if(!session.security)throw Error("加密通知需要支持该功能的原生应用");
  onProgress({state:'credentials',secure:true,message:"正在检查本机保存的连接信息…"});
  const saved=await session.security('inspect');
  if(!saved.registered){
   if(!autoRegister){const error=Error("首次使用请在键盘上解锁 Studio，再通过此应用注册。");error.code='INPUT_REGISTRATION_REQUIRED';throw error;}
   const lock=(await session.rpc({core:{getLockState:true}})).core?.getLockState;
   if(lock!==1){const error=Error("首次使用请在键盘上解锁 Studio，随后会自动完成准备。");error.code='INPUT_REGISTRATION_REQUIRED';throw error;}
   onProgress({state:'registering',secure:true,registered:false,message:"正在授权此应用接收输入状态…"});
   await registerInputClient(session);
  }
  const handshake=async()=>{
   onProgress({state:'credentials',secure:true,registered:true,message:"正在检查本机保存的连接信息…"});
   const begin=await session.security('begin');
   onProgress({state:'authenticating',secure:true,registered:true,message:"正在验证键盘…"});
   return session.custom(ID,inputCodec,{handshake:begin.data});
  };
  let response=await handshake();
  // The keyboard no longer knows this app (its settings were erased, e.g. by a firmware update, while the PC kept
  // its key): register again, as the first time, which needs Studio unlocked on the keyboard, then retry once.
  if(!response.handshake&&response.error?.message==='Authentication failed'){
   const lock=(await session.rpc({core:{getLockState:true}})).core?.getLockState;
   if(!autoRegister||lock!==1){const error=Error("键盘中的注册记录已丢失（可能由固件更新引起）。请在键盘上解锁 Studio 后重新注册。");error.code='INPUT_REGISTRATION_REQUIRED';throw error;}
   onProgress({state:'registering',secure:true,registered:false,message:"正在授权此应用接收输入状态…"});
   await registerInputClient(session);
   response=await handshake();
  }
  if(!response.handshake)throw Error(response.error?.message||"键盘认证失败");
  await session.security('finish',response.handshake.payload,response.handshake);
  passive=false;
 }
 async function decode(packet,kind){
  const plain=await session.security('decrypt',packet.payload,packet);
  return kind==='notification'?inputCodec.notification(plain.data):inputCodec.decode(plain.data);
 }
 async function request(value){
  if(closed)throw Error("输入状态接收已结束");
  let response;
  if(secure){
   const packet=await session.security('encrypt',inputCodec.encode(value));
   response=await session.custom(ID,inputCodec,{secure:{sessionId:packet.sessionId,counter:packet.counter,payload:packet.data}});
   if(!response.secure)throw Error(response.error?.message||"未收到加密响应");
   response=await decode(response.secure,'response');
  }else response=await session.custom(ID,inputCodec,value);
  if(response.error)throw Error(response.error.message);
  return response;
 }
 async function applyState(state){
  if(!state||state.activeLayerIds.length>32||state.layerOrder.length>32||state.keyCount>512||state.pressed.length>64)throw Error("接收到的输入状态无效");
  if(new Set(state.layerOrder).size!==state.layerOrder.length||!state.layerOrder.includes(state.defaultLayerId)||state.activeLayerIds.some(id=>!state.layerOrder.includes(id)))throw Error("层状态无效");
  if(native){await native.state(state);return;}
  epoch=state.epoch;sequence=state.sequence;
  onEvent({kind:'state',activeLayerIds:state.activeLayerIds,defaultLayerId:state.defaultLayerId,layerOrder:state.layerOrder,pressed:keyEvents()?Array.from({length:state.keyCount},(_,i)=>i).filter(i=>state.pressed[i>>3]&(1<<(i&7))):[]});
 }
 async function resync(){
  if(resyncing||closed||passive)return;
  resyncing=true;diagnostics({phase:'input',action:'resync',message:"正在重新同步输入状态"});try{const response=await request({getState:true});if(response.state)await applyState(response.state);}finally{resyncing=false;}
 }
 let native;
 let initialized;const initialState=new Promise(resolve=>initialized=resolve);
 native=await session.nativeInput?.start({secure,modern:true,passive,onSignal:kind=>{if(kind==='live')onEvent({kind:'native-live'});if(kind==='resync')void resync().catch(error=>{diagnostics({phase:'input',action:'resync',level:'error',message:String(error.message||error)});void native?.retry().catch(()=>{});});}});
 const unsubscribe=native?()=>{}:session.subscribe(ID,payload=>{void queue(async()=>{
  await initialState;if(closed)return;
  let n=inputCodec.notification(payload);
  if(secure){if(!n.secure)return;n=await decode(n.secure,'notification');}
  else if(n.secure)return;
  if(!subscribed&&!passive)return;
  if(n.state){if(epoch!==null&&n.epoch===epoch&&n.sequence<sequence)return;await applyState(n.state);return;}
  if(epoch===null||n.epoch!==epoch||n.sequence!==sequence+1){await resync();return;}
  sequence=n.sequence;
  if(n.keyEvent&&keyEvents())onEvent({kind:'key',position:n.keyEvent.position,pressed:n.keyEvent.pressed});
 }).catch(error=>{if(closed)return;const now=Date.now();if(now-lastDiagnostic>=5000){lastDiagnostic=now;diagnostics({phase:'input',action:'receive',level:'error',message:String(error.message||error).slice(0,300)});}void queue(resync).catch(error=>{diagnostics({phase:'input',action:'resync',level:'error',message:String(error.message||error).slice(0,300)});});});});
 try{
  if(!passive){const response=await request({subscribe:{keys:keyEvents(),layers}});if(!response.state)throw Error("缺少初始状态");await applyState(response.state);subscribed=true;}
  if(native&&passive)await native.state(null);
  initialized();
 }catch(error){closed=true;initialized();unsubscribe();await native?.stop();if(secure)await session.security('close').catch(()=>{});throw error;}
 const stop=async({strict=false}={})=>{
  if(closed)return;
  if(!passive){diagnostics({phase:'input',action:'stop',message:"正在请求键盘停止发送输入状态"});try{await queue(()=>request({disableStream:{}}));diagnostics({phase:'input',action:'stopped',message:"已确认键盘停止发送"});}catch(error){diagnostics({phase:'input',action:'stop',level:'error',message:String(error.message||error).slice(0,300)});if(strict)throw error;}}
  closed=true;unsubscribe();await native?.stop();if(secure)await session.security('close');
 };
 stop.receiveOnly=passive;stop.v2=true;stop.secure=secure;
 stop.setKeys=async()=>queue(async()=>{if(closed||passive)return;if(!secure&&session.rpc){const lock=(await session.rpc({core:{getLockState:true}})).core?.getLockState;if(lock!==1)return;}const r=await request({subscribe:{keys:keyEvents(),layers}});if(r.state)await applyState(r.state);});
 return stop;
}
