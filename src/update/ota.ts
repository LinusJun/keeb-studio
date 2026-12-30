import {ISSUER} from './issuer.ts';
import {imageTag, ROLES, START, LIMIT, type Role} from './release.ts';

export const OTA_MAX=128+LIMIT-START;
const string=(v:Uint8Array)=>Array.from(v,b=>b.toString(16).padStart(2,'0')).join('');
const view=(v:Uint8Array)=>new DataView(v.buffer,v.byteOffset,v.byteLength);
export function targets(owner:number,usb=false):Role[]{
  if(usb)return owner===1?['home']:owner===2?['work']:[];
  if(owner===1)return ['home','right','left','joystick','circlepad'];
  if(owner===2)return ['work','right','left'];
  if(owner===3)return ['right','left'];
  return [];
}
export function crc32(bytes:Uint8Array){
  let crc=0xffffffff;
  for(const b of bytes){crc^=b;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (~crc)>>>0;
}
export async function verifyOTA(source:Uint8Array,role:Role){
  if(source.length<128+4096||source.length>OTA_MAX)throw Error('升级文件大小无效');
  const file=new Uint8Array(source),h=view(file), data=file.slice(128);
  if(new TextDecoder().decode(file.subarray(0,8))!=='LISMOTA1'||!ROLES.includes(role)||
     file[8]!==ROLES.indexOf(role)+1||file[9]<10||file[10]!==1||file[11]||
     h.getUint32(12,true)!==START||h.getUint32(16,true)!==data.length||data.length%256)
    throw Error('升级包与设备、分区或格式不匹配');
  const key=await crypto.subtle.importKey('jwk',ISSUER,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,file.slice(64,128),file.slice(0,64)))
    throw Error('升级包签名无效');
  if(string(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))!==string(file.slice(24,56))||
     crc32(data)!==h.getUint32(20,true))throw Error('升级包内容校验失败');
  const sp=h.getUint32(128,true),reset=h.getUint32(132,true);
  const version=file[9],build=string(file.subarray(56,64)),text=new TextDecoder('latin1').decode(data);
  if(sp<=0x20000000||sp>0x20040000||sp%8||!(reset&1)||reset<=START||reset>=START+data.length||
     !text.includes(imageTag(role,{version,build})+'\0')||text.indexOf('LISMFW1|')!==text.lastIndexOf('LISMFW1|'))
    throw Error('应用入口或镜像标识不匹配');
  return {version,build,role,data,header:file.slice(0,128)};
}
export type OtaCall=(request:Uint8Array)=>Promise<Uint8Array>;
export type Ticket={role:Role;build:string;id:string;version:number;usbBoot?:number;requestedAt?:number};
export function usbWaitMessage():string{
  let newest=0,message='';
  for(const role of ['home','work'] as const){
    try{
      const t=JSON.parse(localStorage.getItem('lism.ota.pending.'+role)||'null') as Ticket|null;
      if(t?.role===role && t.usbBoot && Number.isInteger(t.version) && t.requestedAt &&
         t.requestedAt>newest && Math.abs(Date.now()-t.requestedAt)<300000){
        newest=t.requestedAt;
        message=(role==='home'?'Home':'Work')+' · R'+t.version+' USB 更新待核对。请勿拔线，等接收器重启并显示状态页，再通过 USB 连接，前往「设备」核对版本。';
      }
    }catch{ /* unavailable storage */ }
  }
  return message;
}
function message(role:Role,op:number,nonce=0,off=0,body?:Uint8Array){
  const out=new Uint8Array(10+(body?.length??0)),v=view(out);
  out[0]=ROLES.indexOf(role)+1;out[1]=op;v.setUint32(2,nonce,true);v.setUint32(6,off,true);
  if(body)out.set(body,10);return out;
}
async function ask(call:OtaCall,packet:Uint8Array){
  const r=await call(packet);
  if(r.length!==16)throw Error('升级响应不完整');
  return r;
}
export async function identity(call:OtaCall,role:Role){
  const id=await ask(call,message(role,6));
  return {id:string(id.subarray(8)),build:string(id.subarray(0,8))};
}
// On a USB1 configuration grant, core.getLockState is deliberately
// virtualized. R28+ grants wired self-update. Older firmware may request a key chord.
// Wait on the read-only identity operation, never on PROBE/BEGIN or APPLY.
export async function waitUsbAccess(call:OtaCall,role:Role,signal:AbortSignal,onLocked:()=>void,legacy=true){
  if(role!=='home'&&role!=='work')throw Error('USB 更新仅支持直连接收器');
  const end=Date.now()+45000;
  for(;;){
    signal.throwIfAborted();
    try{return await identity(call,role);}
    catch(e){
      if((e as {code?:number}).code!==-13)throw e;
      signal.throwIfAborted();
      if(!legacy)throw Error('USB 更新授权已失效，请重新连接接收器。');
      if(Date.now()>=end)throw Error('旧版接收器等待解锁超时，请再试一次，或通过电脑安装对应的 UF2。');
      onLocked();
      await new Promise<void>(resolve=>{
        const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};
        const timer=setTimeout(done,700);
        signal.addEventListener('abort',done,{once:true});
        if(signal.aborted)done();
      });
    }
  }
}
export async function confirmOTA(call:OtaCall,t:Ticket,boot?:number){
  if(t.usbBoot!==undefined && (!boot||t.usbBoot===boot))throw Error('尚未检测到接收器重启，请保持供电，等它重新启动后连接。');
  const device=await identity(call,t.role);
  if(device.id!==t.id||device.build!==t.build)throw Error('设备或构建号未匹配，请等待重启后重新核对');
  return device;
}
export async function prepareOTA(call:OtaCall,role:Role,source:Uint8Array){
  const image=await verifyOTA(source,role);
  const id=await identity(call,role);
  const p=await ask(call,message(role,0)),nonce=view(p).getUint32(4,true);
  if(p[0]!==ROLES.indexOf(role)+1||!nonce||id.id!==string(p.subarray(8)))throw Error('目标设备变动，请重新连接');
  if(!(p[3]&1))throw Error('外置 Flash 或启动器不兼容，请使用 USB 更新');
  if(!(p[3]&2))throw Error('目标电量低于 40% 或未知，请接上稳定 USB 电源');
  if(p[1]>image.version||(p[1]===image.version&&image.build!==id.build))throw Error('禁止降级或替换同版本的不同构建');
  return {image,nonce,id:id.id,current:p[1],battery:p[2],wired:!!(p[3]&4)};
}
export type Prepared=Awaited<ReturnType<typeof prepareOTA>>;
export async function installOTA(call:OtaCall,p:Prepared,signal:AbortSignal,
  progress:(n:number,total:number)=>void,commit:(t:Ticket)=>void){
  const {image:{role,build,version,header,data},nonce,id}=p;
  let applying=false;
  const send=async(op:number,expected:number,offset=0,body?:Uint8Array)=>{
    signal.throwIfAborted();
    const r=await ask(call,message(role,op,nonce,offset,body)),v=view(r);
    if(v.getUint32(0,true)!==expected||v.getUint32(4,true)!==nonce||r[8]!==op||r[9]!==ROLES.indexOf(role)+1)
      throw Error('设备确认的传输进度不匹配，已停止');
  };
  try{
    await send(1,0,0,header);
    for(let off=0;off<data.length;off+=256){
      const chunk=data.subarray(off,off+256);
      for(let retry=0;;retry++){
        try{await send(2,off+chunk.length,off,chunk);break;}
        catch(e){if(retry>=2||![-110,-12,-11].includes(Number((e as {code?:number}).code)))throw e;}
      }
      progress(off+chunk.length,data.length);
    }
    await send(3,data.length);
    const target=await identity(call,role);
    if(target.id!==id)throw Error('目标已更换，停止安装');
    signal.throwIfAborted();
    commit({role,build,version,id});
    applying=true;
    await send(4,data.length);
  }catch(e){
    if(!applying)await call(message(role,5,nonce)).catch(()=>{});
    throw e;
  }
}

// Only IDENTITY is retried. After APPLY there is never a second install attempt.
export async function waitForHalf(call:OtaCall,t:Ticket,signal:AbortSignal,
    sleep=(n:number)=>new Promise<void>(done=>setTimeout(done,n)),attempts=40){
  if(t.role!=='left'&&t.role!=='right')throw Error('仅支持左右手回连核验');
  for(let i=0;i<attempts;i++){
    signal.throwIfAborted();await sleep(2000);signal.throwIfAborted();
    let actual;
    try{actual=await identity(call,t.role);}
    catch(e){if([-107,-11,-16,-19,-110,-114].includes((e as {code:number}).code))continue;throw e;}
    if(actual.id!==t.id)throw Error('已连接的设备发生变化，已停止后续更新');
    if(actual.build===t.build)return actual;
  }
  throw Error('设备尚未回报目标构建。保持供电，重新连接后核对版本。');
}
