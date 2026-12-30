import {useEffect,useState} from 'react';
import type {LisMController} from '../lib/lism-session';
import type {Diagnostics} from '../lib/lism-plus';

import {lang} from '../lib/i18n';
const en = lang==='en';
/** Only the read-only diagnostic command. Re-reading the hardware status here would
 * invalidate a profile confirmation token. No overlap, hidden-page or background polling. */
export function LinkView({control,initial,paused}:{control:LisMController;initial:Diagnostics;paused:boolean}){
  const [diag,setDiag]=useState(initial),[live,setLive]=useState(false),[note,say]=useState('');
  useEffect(()=>setDiag(initial),[initial]);
  useEffect(()=>{
    if(!live||paused)return;
    let cancelled=false,timer:number|undefined;
    const stop=()=>setLive(false);
    const tick=async()=>{
      if(document.hidden||cancelled){stop();return;}
      try{
        const d=await control.diagnostics();
        if(!cancelled){setDiag(d);timer=window.setTimeout(tick,1000);}
      }catch{if(!cancelled){say(en?'Refresh interrupted. Showing last readings. ':'刷新中断，保留上次读数。');stop();}}
    };
    const limit=window.setTimeout(stop,60000);
    document.addEventListener('visibilitychange',stop);
    void tick();
    return ()=>{cancelled=true;clearTimeout(timer);clearTimeout(limit);document.removeEventListener('visibilitychange',stop);};
  },[control,paused,live]);
  const role=control.state.role;
  return <section data-links="" className="space-y-3 rounded-xl border border-line bg-ground p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{en?'Connection overview':'连接概览'}</h3>
      <button type="button" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs" aria-pressed={live}
        onClick={()=>{say('');setLive(!live);}}>{live?(en?'Stop':'停止刷新'):(en?'Watch for 60 s':'实时查看 60 秒')}</button>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:flex sm:items-stretch">
      {diag.history.slice(0,role===1?4:2).map((h,i)=>{
        const last=h.samples[0],current=h.online&&!!last;
        return <div key={i} className="min-w-0 flex-1 rounded-lg border border-line bg-panel p-2">
          <p className="flex flex-wrap items-center gap-1 text-sm"><span aria-hidden="true" className={'size-2 shrink-0 rounded-full '+(current?'bg-emerald-500':'bg-muted/40')}/>{[en?'Left':'左手',en?'Right':'右手','JP19','CirclePad'][i]}</p>
          <p className="mt-1 text-xs tabular-nums text-muted">{last?(current?'':en?'Last ':'上次 ')+last.pct+'%':en?'No report':'待上报'}</p>
        </div>;
      })}
    </div>
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <b>{['','Home','Work',en?'Standalone right':'独立右手'][role]}</b><span aria-hidden="true">→</span>
      <span>{[en?'Disconnected':'未连接','USB',en?'Bluetooth LE':'蓝牙 BLE'][diag.output]}</span>
    </div>
    <p className="text-xs leading-relaxed text-muted">{note || (control.demo?(en?'Demo data. ':'演示数据。'):'')}{en?'Dots indicate battery reports. R'+diag.release+' does not report RSSI.':'圆点表示电量上报状态。R'+diag.release+' 未提供无线信号强度。'}{live&&(en?' Refreshes once per second until you leave.':'每秒读取一次，离开页面自动停止。')}</p>
  </section>;
}
