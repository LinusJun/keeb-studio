import {useEffect,useRef,useState} from 'react';
import type {LisMController} from '../lib/lism-session';
import {fetchBounded,fileOf,names,signedRelease,type Role} from '../update/release';
import {waitForHalf,confirmOTA,installOTA,OTA_MAX,prepareOTA,targets,waitUsbAccess,type Ticket} from '../update/ota';
import {androidTransfer} from '../lib/android-transport';
import {useAsk} from './Dialog';
import {Card} from './SettingsPages';

const button='rounded-lg border border-line px-3 py-2 disabled:opacity-50';
async function readCatalog() {
  const root=new URL(import.meta.env.BASE_URL+'update/',window.location.origin+'/');
  const meta=await fetchBounded(new URL('firmware/',root),'firmware.json',32000);
  const release=await signedRelease(new TextDecoder().decode(meta));
  return {release,root};
}
async function bundled(role:Role) {
  const {release,root}=await readCatalog();
  const file=fileOf(release,role).file.replace('.uf2','.lismota');
  const packet=await fetchBounded(new URL('ota/',root),file,OTA_MAX);
  if(packet[9]!==release.version||Array.from(packet.slice(56,64),x=>x.toString(16).padStart(2,'0')).join('')!==release.build)
    throw Error('清单与升级包版本不符，请重新加载');
  return packet;
}
const key=(role:Role)=>'lism.ota.pending.'+role;
const pendingFor=(role:Role):Ticket|null=>{
  try {const t=JSON.parse(localStorage.getItem(key(role))||'null');return t?.role===role?t:null;}catch{return null;}
};
function problem(e:unknown,usb=false){
  const c=(e as {code?:number})?.code;
  if(usb && c===-13)return 'USB 更新授权或签名校验失败，请重新连接接收器并使用对应的签名包。';
  if(usb && c===-107)return 'USB 连接已断开，请重新连接直插的接收器。';
  if(c===-107)return '目标未在线。请确认设备已通过 BLE 连接，且目标也已先用 USB 安装 R10 或以上版本。';
  if(c===-22||c===-95||c===-38)return '设备暂不支持这项更新，请先用 USB 安装 R10 或以上版本。';
  if(c===-11)return '设备未就绪或电量较低，请接入稳定电源，松开按键后重试。';
  if(c===-13)return '请检查 Studio 解锁状态和固件签名。';
  return (e as Error)?.message||'连接已断开，请重新连接后核对版本。';
}
export function LisMOta({control,disabled,onBusyChange,usb=false}:{
  usb?:boolean;
  control:LisMController;disabled:boolean;onBusyChange?:(busy:boolean)=>void;
}){
  const ask=useAsk(),available=targets(control.state.role,usb);
  const [role,choose]=useState<Role>(available[0]), [file,setFile]=useState<File>();
  const [status,setStatus]=useState(''), [percent,setPercent]=useState(0);
  const [busy,setBusy]=useState(false), [writing,setWriting]=useState(false);
  const operation=useRef<AbortController|null>(null),sent=useRef(false);
  const valid=useRef(!disabled);valid.current=!disabled;
  const waiting=pendingFor(role);
  const [unlocking,setUnlocking]=useState(false);
  const [streaming,setStreaming]=useState(false);
  const [installSent,setInstallSent]=useState(false);
  const [catalog,showCatalog]=useState('正在验证随附版本…');
  useEffect(()=>{
    let active=true;
    void readCatalog().then(({release:r})=>{
      if(active)showCatalog('随附固件 R'+r.version+' · '+r.build+' · 已验证签名');
    },()=>{if(active)showCatalog('随附清单未通过验证，请重新加载或选择本地签名包。');});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{valid.current=!disabled;return ()=>{valid.current=false;if(!sent.current)operation.current?.abort();};},[control]);
  useEffect(()=>{if(!busy)return;onBusyChange?.(true);
    const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',guard);
    return ()=>{onBusyChange?.(false);window.removeEventListener('beforeunload',guard);};
  },[busy,onBusyChange]);
  async function run(check?:Ticket){
    if(operation.current||disabled||!available.includes(role)||(!check && installSent))return;
    const abort=new AbortController();operation.current=abort;sent.current=false;
    const call=(b:Uint8Array)=>control.ota(b);
    setBusy(true);setPercent(0);setStatus(check?'正在核对设备和构建号…':'正在验证签名和接收设备…');
    let screen:WakeLockSentinel|undefined,transfer=false;
    const boot=control.state.boot,owner=control.state.role;
    const verifyLink=()=>{
      abort.signal.throwIfAborted();
      if(!valid.current || control.state.boot!==boot || control.state.role!==owner)
        throw Error('连接、配置或设备已变化，请重新检查。');
    };
    const checkUsb=async()=>{
      if(!usb)return;
      // Read the connected receiver's revision, not the bundled image.
      // Only older firmware can require a chord. Never retry a write.
      const legacy=(await control.diagnostics()).release<28;
      verifyLink();
      const result=await waitUsbAccess(call,role,abort.signal,()=>{
        setUnlocking(true);
        setStatus('旧版接收器正在等待键盘解锁，最长 45 秒。解锁后会自动继续。');
      },legacy);
      verifyLink();setUnlocking(false);setStatus('USB 已授权，正在核对接收器…');
      return result.id;
    };
    setStreaming(false);setUnlocking(false);
    try {
      if(check){
        await checkUsb();verifyLink();
        await confirmOTA(call,check,boot);verifyLink();
        localStorage.removeItem(key(role));setStatus('已读回相同设备，当前为 R'+check.version+' · '+check.build);return;
      }
      if(file && (file.size>OTA_MAX||!file.name.toLowerCase().endsWith('.lismota')))throw Error('请选择此设备的 .lismota 文件');
      const packet=file?new Uint8Array(await file.arrayBuffer()):await bundled(role);
      abort.signal.throwIfAborted();
      const granted=await checkUsb();verifyLink();
      const p=await prepareOTA(call,role,packet);
      verifyLink();
      if(usb && (granted!==p.id || !p.wired))throw Error('接收器或 USB 供电状态发生变化，已停止更新。');
      const ok=await ask.confirm({
        title:names[role]+' · R'+p.current+' → R'+p.image.version,warning:true,
        body:(usb?'手机 USB 直连 · ':'')+'设备尾号 '+p.id.slice(-6)+' · '+(p.wired?'已接 USB':('电量 '+p.battery+'%'))+'。'+
          (p.current===p.image.version?'将重装相同版本。':'')+
          (usb?'请先备份并松开按键。传输到 100% 后仍需写入和重启，请保持前台和供电，勿拔线。中途断电可能需要用电脑 UF2 恢复。':'请保持供电、设备靠近并停止输入。传输后将自动写入并重启，写入中断需要用 USB 恢复。请先备份配置。'),
        ok:'确认更新此设备'
      });
      if(!ok||abort.signal.aborted||!valid.current){setStatus('已取消，未安装。');return;}
      verifyLink();
      transfer=true;await androidTransfer(true,control.session,usb);
      verifyLink();
      screen=await navigator.wakeLock?.request('screen').catch(()=>undefined);
      verifyLink();setStreaming(true);
      setStatus(usb?'正在通过 USB 传输，请保持当前页面和供电。':'正在传输，请保持当前页面…');
      await installOTA(call,p,abort.signal,(n,total)=>{
        setPercent(Math.floor(n*100/total));if(n===total)setStatus('正在核对暂存区的完整镜像…');
      },ticket=>{
        verifyLink();
        localStorage.setItem(key(role),JSON.stringify(usb?{...ticket,usbBoot:boot,requestedAt:Date.now()}:ticket));
        sent.current=true;if(usb)setInstallSent(true);setWriting(true);setStatus('正在请求安装，请勿断电。重启后重新连接并核对版本。');
      });
      setStatus(usb?'安装请求已接收。请勿拔线，等待状态页恢复，再通过 USB 连接并核对重启后的版本。':'安装请求已接收。请等设备重启后重新连接，选择同一设备核对版本。');
    } catch(e){
      setStatus(sent.current?'安装结果待确认，请保持供电，等重启后重新连接核对版本。':
        abort.signal.aborted?'已停止操作，未发送安装指令。':problem(e,usb));
    } finally{
      if(transfer)await androidTransfer(false,control.session,usb).catch(()=>{});
      setUnlocking(false);setStreaming(false);
      void screen?.release().catch(()=>{});setBusy(false);setWriting(false);operation.current=null;
    }
  }
  async function both(){
    if(usb||busy||disabled||file||operation.current||!available.includes('left')||!(control.state.role===1||control.state.role===2))return;
    const task=new AbortController(),boot=control.state.boot,owner=control.state.role;
    operation.current=task;sent.current=false;setBusy(true);setPercent(0);
    const verify=()=>{
      task.signal.throwIfAborted();
      if(!valid.current||boot!==control.state.boot||owner!==control.state.role)throw Error('连接已变化，已停止后续更新。');
    };
    const call=(data:Uint8Array)=>{verify();return control.ota(data);};
    let transfer=false,screen:WakeLockSentinel|undefined;
    try{
      const plan:{side:'left'|'right';bytes:Uint8Array;id:string;version:number;current:number;build:string}[]=[];
      for(const side of ['left','right'] as const){
        setStatus('正在检查'+names[side]+'的设备标识、电量和固件签名…');
        const check=pendingFor(side);
        if(check){await confirmOTA(call,check,boot);localStorage.removeItem(key(side));}
        const bytes=await bundled(side),q=await prepareOTA(call,side,bytes);
        if(q.current!==q.image.version)plan.push({side,bytes,id:q.id,version:q.image.version,current:q.current,build:q.image.build});
      }
      if(!plan.length){setStatus('左右手均已核对，无需更新。');return;}
      if(plan.some(x=>x.build!==plan[0].build))throw Error('左右手构建不一致，请重新载入');
      const ok=await ask.confirm({title:'依次更新左右手？',warning:true,
        body:plan.map(x=>names[x.side]+' R'+x.current+' → R'+x.version).join('，')+'。先备份并保持供电。每一只重启并核对设备与构建号后，才会继续下一只。接收器单独更新。',
        ok:'确认顺序更新'});
      if(!ok){setStatus('未发送安装请求');return;}
      verify();transfer=true;await androidTransfer(true,control.session,false);
      screen=await navigator.wakeLock?.request('screen').catch(()=>undefined);
      for(const target of plan){
        verify();const {side,id,bytes}=target;
        const fresh=await prepareOTA(call,side,bytes);
        if(fresh.id!==id||fresh.current!==target.current)throw Error('目标已变化，已停止后续更新');
        choose(side);setPercent(0);setStatus('正在传输至'+names[side]+'…');setStreaming(true);
        let ticket:Ticket|undefined;
        await installOTA(call,fresh,task.signal,(n,total)=>setPercent(Math.floor(100*n/total)),t=>{
          verify();localStorage.setItem(key(side),JSON.stringify(t));ticket=t;
          sent.current=true;setWriting(true);setStatus(names[side]+'正在安装，请保持供电并等待重新连接…');
        });
        if(!ticket)throw Error('缺少安装记录');
        await waitForHalf(call,ticket,task.signal);
        verify();localStorage.removeItem(key(side));sent.current=false;setWriting(false);
      }
      setStatus('左右手版本均已核对。接收器请单独更新。');
    }catch(e){
      setStatus(sent.current?'安装结果待核对，请保持供电。已停止后续更新。'+problem(e):task.signal.aborted?'已停止未开始的更新。':problem(e));
    }finally{
      if(transfer)await androidTransfer(false,control.session,false).catch(()=>{});
      await screen?.release().catch(()=>{});
      setStreaming(false);setWriting(false);setBusy(false);operation.current=null;
    }
  }
  if(!available.length)return null;
  return <Card title={(usb?'USB 固件更新':'蓝牙 OTA 更新')+(file?' · 选定文件':'')}>
    <div className="space-y-3 text-sm leading-relaxed">
      {usb ? <div className="space-y-1">
        <p className="font-medium">{names[role]} · USB 直连</p>
        <p className="text-muted">只更新当前接收器。接收器已安装 R28 或更新版本时，无需按键解锁。先保存并备份配置，点「检查并更新」后在手机上确认。进度到 100% 后保持接线和供电，等接收器重启再重连核对版本。</p>
      </div> : <p className="text-muted">蓝牙更新要求当前主控和目标设备均已安装 R10 或以上版本。旧版请先用电脑通过 USB 安装随附固件。以后用已配对的手机或电脑连接并解锁 Studio，一次更新一台。请先保存并备份配置。</p>}
      <p className="break-all rounded-lg bg-ground p-3 text-sm tabular-nums">{catalog}</p>
      {!usb && <label className="flex flex-wrap items-center gap-3">更新目标
        <select aria-label="更新目标" className="min-w-0 max-w-full rounded-lg border border-line bg-ground px-3 py-2" value={role} disabled={busy}
          onChange={e=>{choose(e.target.value as Role);setFile(undefined);setStatus('');setPercent(0);}}>
          {available.map((r,i)=><option value={r} key={r}>{names[r]}{i?' · 经当前设备转发':' · 当前设备'}</option>)}
        </select>
      </label>}
      {!installSent&&!busy&&<div className="flex flex-wrap items-center gap-2">
        <label className={button+' max-w-full cursor-pointer break-all'}>{file?file.name:'选择本地 .lismota'}
          <input type="file" key={role} disabled={busy} className="sr-only" onChange={e=>{setFile(e.target.files?.[0]);e.target.value='';setStatus('');}}/>
        </label>
        {file ? <button className="underline" disabled={busy} onClick={()=>setFile(undefined)}>改用随附版本</button> : <span className="text-muted">默认使用随附签名包</span>}
      </div>}
      {waiting&&!busy&&<div className="flex flex-wrap items-center gap-2">R{waiting.version} · 待核对
        <button className={button} disabled={disabled||busy} onClick={()=>void run(waiting)}>核对重启后的版本</button>
      </div>}
      {unlocking && <div role="status" className="space-y-1 rounded-lg border border-line bg-ground p-3">
        <p className="font-semibold">旧版接收器需要按键解锁</p>
        <p>在 Base 层按住左手底排最左边的 Delete，轻点右手底排最左边的退格键，然后松开两键。改过键位请用自己的 Studio 解锁键。升级到 R28 后，手机 USB 更新无需再按键。</p>
      </div>}
      {busy?<div className="space-y-2">
          {streaming && <><progress aria-label="传输进度" className="h-2 w-full overflow-hidden rounded-full accent-emerald-500" value={percent} max={100}/>
          <span>已传输 {percent}%</span></>} {!writing&&<button className={button} onClick={()=>operation.current?.abort()}>{streaming?'取消传输':'取消'}</button>}
        </div>:!installSent&&<button disabled={disabled} className={button+' border-text bg-text font-medium text-ground'} onClick={()=>void run()}>检查并更新</button>}
      {!busy&&!usb&&!file&&control.state.role!==3&&<button disabled={disabled} type="button" className={button+' ml-2'} onClick={()=>void both()}>依次更新左右手</button>}
      {disabled&&!busy&&<p>{usb?'请确认 USB 连接正常，并保存或放弃未提交的更改。':'请解锁 Studio 并处理待保存的更改。'}</p>}
      {status&&<p role="status" className="break-words">{status}</p>}
    </div>
  </Card>;
}
