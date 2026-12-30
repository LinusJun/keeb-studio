import {useEffect,useRef,useState} from 'react';
import {decodeRadio,encodeOptions,powers,type DeviceOptions as Values,type OptionsSnapshot} from '../lib/device-options';
import type {LisMController} from '../lib/lism-session';

const input='min-w-0 rounded-lg border border-line bg-panel px-2 py-2 text-sm text-text';
const row='grid grid-cols-2 gap-2 sm:grid-cols-3';
const btn=input+' disabled:opacity-40';
const os=['自动识别','Windows','macOS','Linux','iOS','Android'];
const host=['USB','BLE 1','BLE 2','BLE 3','BLE 4','BLE 5'];
const map=['US','JIS','US · 交换 Ctrl 和 ⌘','JIS · 交换 Ctrl 和 ⌘','US · 仅 Apple 交换','JIS · 仅 Apple 交换'];
const wheel=['指针','','纵向滚轮','横向滚轮','双向滚轮 · Device'];
const links=['左手','右手','JP19','CirclePad','蓝牙主机'];
export function DevicePreferences({control,locked,refresh,scroll=false,onBusyChange}:{
  control:LisMController;locked:boolean;refresh:number;scroll?:boolean;onBusyChange?:(b:boolean)=>void
}){
  const [loaded,setLoaded]=useState<OptionsSnapshot|null>(), [form,edit]=useState<Values>();
  const [report,update]=useState<ReturnType<typeof decodeRadio>>();
  const [note,notify]=useState(''),[error,fail]=useState(''),[busy,setBusy]=useState(false);
  const [retry,reload]=useState(0),[names,labels]=useState<string[]>([]);
  const [consent,grant]=useState<boolean>();
  const stamp=useRef(0),saving=useRef(false),right=control.state.role===3;
  const [slot,select]=useState(right?1:0);
  useEffect(()=>{
    const id=++stamp.current;let live=true;
    grant(undefined);setLoaded(undefined);edit(undefined);update(undefined);fail('');notify('');setBusy(false);
    if(!locked)void (async()=>{
      try{
        const data=await control.deviceOptions();
        if(!live)return;
        setLoaded(data);
        if(!data)return;
        edit(data.value);
        const layers=await control.layerNames();if(!live)return;
        labels(layers);
        if(!scroll){
          const enabled=await control.streamConsent();
          if(!live)return;grant(enabled);
          const r=await control.radio();
          if(live){update(r);select(right&&r.host===0?1:r.host);}
        }
      }catch(e){if(live)fail((e as Error).message);}
    })();
    return ()=>{live=false;if(stamp.current===id)stamp.current++;};
  },[control,locked,refresh,retry,scroll,right]);
  useEffect(()=>{if(!busy)return;onBusyChange?.(true);return ()=>onBusyChange?.(false);},[busy,onBusyChange]);
  if(locked)return null;
  if(loaded===null)return <p className="text-sm text-muted">以下扩展设置需要 R26 主控固件，现有设置仍可使用。</p>;
  const patch=(p:Partial<Values>)=>{edit(old=>old&&({...old,...p}));notify('');fail('');};
  const set=(k:'power'|'os'|'wheel'|'maps'|'layers',i:number,x:number)=>{
    if(form)patch({[k]:form[k].map((v,j)=>i===j?x:v)});
  };
  const run=async(write:boolean)=>{
    if(!loaded||!form||saving.current)return;
    const ticket=stamp.current;
    const valid=()=>stamp.current===ticket;
    setBusy(true);saving.current=true;fail('');notify('');
    try{
      if(write){
        encodeOptions(form);
        const next=await control.saveOptions(form,loaded,valid);
        if(valid()){setLoaded(next);edit(next.value);notify('已保存并回读确认。');}
      }else{
        update(undefined);
        const sample=await control.radio();
        if(valid())update(sample);
      }
    }catch(e){if(valid())fail((e as Error).message);}
    finally{saving.current=false;if(valid())setBusy(false);}
  };
  const dirty=loaded&&form&&JSON.stringify(form)!==JSON.stringify(loaded.value);
  const layer=(i:number)=>i+' · '+(names[i]||'Layer '+i);
  return <fieldset className="min-w-0 space-y-4 rounded-xl border border-line bg-panel p-4 text-sm" disabled={busy}>
    <div className="flex items-center justify-between gap-3">
      <h3 className="font-semibold">{scroll?'按层选择滚动模式':'无线与主机规则'}</h3>
      {loaded&&!scroll&&<button className={btn} onClick={()=>void run(false)}>刷新信号</button>}
    </div>
    {!loaded&&!error&&<p role="status">正在读取设备设置…</p>}
    {form&&(scroll?<><p className="text-muted">仅最高活动层生效。双向模式使用现有的 Device 滚动吸附设置。</p>
      <div className="grid gap-3 sm:grid-cols-2">{form.wheel.map((v,i)=><label key={i} className="grid gap-1">{layer(i)}
        <select className={input} value={v} onChange={e=>set('wheel',i,+e.target.value)}>{[0,2,3,4].map(j=><option key={j} value={j}>{wheel[j]}</option>)}</select>
      </label>)}</div>
      <label className="flex gap-2"><input type="checkbox" checked={form.reverse} onChange={e=>patch({reverse:e.target.checked})}/>反转横向滚动</label>
      <label className="flex gap-2"><input type="checkbox" checked={form.layerFlash} onChange={e=>patch({layerFlash:e.target.checked})}/>切层时左右手短闪提示（需 R26 左右手）</label>
    </>:<>
      {report&&<>
        <div className={row}>{report.links.map((db,i)=>((right&&[1,2,3].includes(i))||(control.state.role===2&&[2,3].includes(i)))?null:
          <div className="rounded-lg bg-ground p-3" key={i}><span className="text-muted">{links[i]}</span>
          <div className="mt-1 font-semibold tabular-nums">{db===null?'—':db+' dBm'}</div></div>)}</div>
        <p className="text-muted">{control.demo?'演示数据 · ':''}{host[report.host]} · {os[report.os]||'未知'} · 当前主控发射功率 {report.power} dBm。横线表示没有读数。按需刷新，不持续扫描。</p>
        {report.nameFailed&&<p role="alert">设备未能应用广播名，请重读或重新上电。</p>}
        <details><summary className="cursor-pointer">连接及故障记录 · {report.incidents.length}</summary>
          <p>{report.last?'上次断开原因 0x'+report.last.toString(16)+' · 开机后 '+report.at+' 秒':'本次开机尚无断开记录'}</p>
          {report.incidents.map((x,i)=><p key={i}>记录 {x.boot} · 类型 {x.type} · 开机后 {x.seconds} 秒</p>)}
        </details>
      </>}
      <label className="grid gap-1">蓝牙广播名<input className={input} maxLength={15} placeholder="LisM" value={form.name} onChange={e=>patch({name:e.target.value})}/></label>
      <p className="text-muted">可用英文、数字和半角符号，留空恢复 LisM。已配对主机可能缓存旧名。请保留系统配对。</p>
      <div className={row}>{form.power.map((db,i)=>right&&i===2?null:<label key={i} className="grid gap-1">{[right?'右手主控':'接收器','左手','右手'][i]}
        <select className={input} value={db} onChange={e=>set('power',i,+e.target.value)}>{powers.map(p=><option key={p} value={p}>{p} dBm</option>)}</select>
      </label>)}</div>
      <p className="text-muted">默认 +8 dBm。左右手需要 R26 才能跟随主控调整，降低功率可能缩短连接距离。</p>
      <div className="flex flex-wrap gap-1">{host.map((h,i)=>right&&!i?null:<button key={i} className={btn+(i===slot?' !bg-text !text-panel':'')} aria-pressed={i===slot} onClick={()=>select(i)}>{h}</button>)}</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">主机系统<select className={input} value={form.os[slot]} onChange={e=>set('os',slot,+e.target.value)}>{os.map((x,i)=><option value={i} key={i}>{x}</option>)}</select></label>
        <label className="grid gap-1">键位转换<select className={input} value={form.maps[slot]} onChange={e=>set('maps',slot,+e.target.value)}>{map.map((x,i)=><option value={i} key={i}>{x}</option>)}</select></label>
      </div>
      {consent!==undefined&&<details><summary className="cursor-pointer">Chirakey 加密按键显示 · {consent?'已允许':'关闭'}</summary>
        <p className="my-2 text-muted">允许登记的可视化应用读取按键位置和层变化。仅在需要时开启，使用前请在键盘上实体解锁。授权单独保存，备份不会开启它。</p>
        <button className={btn} onClick={async()=>{
          if(saving.current||!window.confirm(consent?'停止向可视化应用发送按键状态？':'允许通过实体解锁登记的 Chirakey 客户端接收按键事件？'))return;
          const token=stamp.current;
          saving.current=true;setBusy(true);fail('');
          try{const state=await control.streamConsent(!consent,consent);if(token===stamp.current)grant(state);}
          catch(e){if(token===stamp.current)fail((e as Error).message);}
          finally{saving.current=false;if(token===stamp.current)setBusy(false);}
        }}>{consent?'停止显示':'允许加密显示'}</button>
      </details>}
      <details><summary className="cursor-pointer">按系统自动选层</summary>
        <p className="my-2 text-muted">已有蓝牙槽位规则优先。系统识别仅供参考，可在上方手动指定。</p>
        <div className={row}>{form.layers.map((v,i)=><label className="grid gap-1" key={i}>{i?os[i]:'未识别'}
          <select className={input} value={v} onChange={e=>set('layers',i,+e.target.value)}><option value={0}>保持当前层</option>{Array.from({length:8},(_,j)=><option key={j} value={j+1}>{layer(j)}</option>)}</select>
        </label>)}</div>
      </details>
    </>)}
    {form&&<div className="flex flex-wrap gap-2">
      <button disabled={!dirty} className={btn+' !bg-text !text-panel'} onClick={()=>void run(true)}>单独保存此组设置</button>
      {dirty&&<button className={btn} onClick={()=>edit(loaded?.value)}>还原输入</button>}
      {dirty&&<span className="self-center text-muted">尚未写入，离开本页会丢弃本组输入</span>}
    </div>}
    {busy&&<p role="status">正在与设备通信…</p>}
    {note&&<p role="status">{note}</p>}
    {error&&<div role="alert" className="text-danger">{error} <button className={btn} onClick={()=>reload(n=>n+1)}>重读</button></div>}
  </fieldset>;
}
