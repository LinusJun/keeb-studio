import {CLIENT_RELEASE} from '../lib/client-release';
import {useEffect,useRef,useState} from 'react';
import {PING,PONG,PROTOCOL,readRelayMessage,textResult} from '../../mcp/core/protocol.ts';
import type {LisMController} from '../lib/lism-session';
import {LisMModel,offsets as O} from '../lib/lism-model';
import {describeLayer,proposal,tools} from '../lib/assistant-tools';
type Props={control:LisMController;blocked:boolean;onChanged:()=>Promise<void>;confirm:(text:string)=>Promise<boolean>};
const btn='rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50';
function key(h:number){const k=h&65535;return k>=4&&k<=29?String.fromCharCode(k+61):'HID '+k;}
export function LisMAssistant(props:Props){
 const [active,set]=useState(false),[status,note]=useState(''),[text,type]=useState(''),[busy,wait]=useState(false);
 const latest=useRef(props),inflight=useRef(false),epoch=useRef(0);latest.current=props;
 const sock=useRef<WebSocket|null>(null);
 function stop(){epoch.current++;sock.current?.close();sock.current=null;set(false);note('已关闭中继');}
 useEffect(()=>()=>{epoch.current++;sock.current?.close();sock.current=null;},[props.control]);
 useEffect(()=>{if(props.blocked&&sock.current)stop();},[props.blocked]);
 async function execute(name:string,args:Record<string,unknown>){
  const token=epoch.current,p=latest.current,c=p.control;
  const valid=()=>token===epoch.current&&latest.current.control===c&&!latest.current.blocked;
  if(inflight.current||!valid())throw Error('需等设备就绪并处理未保存更改');
  inflight.current=true;wait(true);
  try {
   const r=await c.export(),m=new LisMModel(Uint8Array.from(r.model));
   if(!valid())throw Error('连接已变更');
   if(name==='get_keyboard')return {role:r.role,layers:Array.from({length:8},(_,i)=>m.text(O.layers+i*24,24))};
   if(name==='get_layer')return describeLayer(m,args.layer);
   if(name!=='propose_keys')throw Error('未知操作');
   const changes=proposal(m,args.keys);
   const list=changes.map(b=>'层 '+b.layer+' · 位置 '+b.position+'   '+key(b.previous)+' → '+key(b.usage)).join('\n');
   if(!(await p.confirm(list))||!valid())throw Error('已取消');
   await c.proposeKeys(changes,r.state,valid);
   if(valid())await p.onChanged();
   return '已应用到临时配置，检查键位后请手动保存。';
  }finally{inflight.current=false;wait(false);}
 }
 function start(){
   const w=new WebSocket('ws://127.0.0.1:47322/page');sock.current=w;set(true);note('正在连接本地中继…');
   const ok=()=>sock.current===w&&w.readyState===WebSocket.OPEN;
   w.onopen=()=>{if(ok()){w.send(JSON.stringify({type:'hello',protocol:PROTOCOL,app:'keeb-studio',version:'R'+CLIENT_RELEASE,tools}));note('中继已连接，仅在本页保持');}};
   w.onclose=()=>{if(sock.current===w){stop();note('本地中继未连接，请先在本机启动，或粘贴改键建议。');}};
   w.onmessage=async e=>{
      if(!ok()||typeof e.data!=='string'||e.data.length>12000)return;
      if(e.data===PING){w.send(PONG);return;}
      const m=readRelayMessage(e.data);if(!m)return;
      let result;try{result=textResult(JSON.stringify(await execute(m.name,m.arguments)));}catch(err){result=textResult((err as Error).message,true);}
      if(ok())w.send(JSON.stringify({type:'result',id:m.id,result}));
   };
 }
 return <details className="rounded-xl border border-line bg-panel p-5" onToggle={e=>{if(!e.currentTarget.open && active)stop();}}>
  <summary className="cursor-pointer font-semibold">本地 AI 助手 · MCP</summary>
  <p className="my-3 text-sm text-muted">开启后，本机助手可读取八层静态键位并提出改键建议。每次写入都需确认，再由你保存。中继不会读取实时输入或配对信息。离开此页即断开。</p>
  <button type="button" className={btn} disabled={!active&&(props.blocked||busy)} onClick={()=>{try{active?stop():start();}catch(e){stop();note((e as Error).message);}}}>{active?'断开中继':'连接本机中继'}</button>
  <p className="mt-4 text-sm">也可直接粘贴助手建议。层号 0–7，本体位置 0–41，usage 为键盘 HID 编号。</p>
  <textarea className="mt-2 w-full rounded border border-line bg-panel p-2 font-mono text-sm" aria-label="改键建议" placeholder={'{"keys":[{"layer":0,"position":0,"usage":20}]}'} value={text} maxLength={8192} onChange={e=>type(e.target.value)}/>
  <button type="button" className={btn} disabled={busy||props.blocked||!text.trim()} onClick={async()=>{try{note(String(await execute('propose_keys',JSON.parse(text))));}catch(e){note((e as Error).message);}}}>预览改动</button>
  <p role="status" className="mt-2 text-sm">{status}</p>
 </details>;
}
