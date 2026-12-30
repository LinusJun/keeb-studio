import {useEffect,useRef,useState} from 'react';
import type {LisMController} from '../lib/lism-session';
import type {Advanced,Hardware,Diagnostics} from '../lib/lism-plus';
import {useAsk} from './Dialog';

export type AdvancedProps={control:LisMController;locked:boolean;refresh:number;onChanged:()=>Promise<unknown>;onBusyChange?:(b:boolean)=>void};
const field='w-full min-w-0 rounded-lg border border-line bg-panel px-3 py-2 text-sm';
const btn='rounded-lg border border-line px-3 py-2 text-sm font-medium disabled:opacity-40';
const grid='grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2';
const muted='text-sm leading-relaxed text-muted';
const colors=['','红色','绿色','黄色','蓝色','洋红','青色','白色'];
const swatches=['','#e74645','#2caf72','#e9ba29','#416fe5','#c355af','#1eb3b6','#fafafa'];
const confirmState=(n:number)=>['待确认','已应用','硬件未确认'][n]||'未知';
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
import {ProspectorView} from './ProspectorView';
import {ReceiverPreview} from './ReceiverPreview';
import {LinkView} from './LinkView';
type Page='connection'|'device'|'led'|'cpi';
export function LisMAdvanced({control,locked,refresh,onChanged,onBusyChange,page,pending}:AdvancedProps & {page:Page;pending?:boolean}){
  const [draft,set]=useState<Advanced>(),[status,report]=useState<Hardware>(),[busy,block]=useState(false);
  const [diag,describe]=useState<Diagnostics>(),[layers,layerNames]=useState<string[]>([]);
  const [note,tell]=useState(''),[error,fail]=useState(''),[reload,reread]=useState(0);
  const ask=useAsk(),stamp=useRef(0),rev=useRef(0),dirty=useRef(false);
  const role=control.state.role;
  const [view,setView]=useState<number>(),[notice,inform]=useState(''),[viewError,setViewError]=useState('');
  const [palette,setPalette]=useState<number>(),[paletteError,setPaletteError]=useState('');
  const loadPalette=async(valid:()=>boolean)=>{
    if(page!=='device'||role===3||!valid())return;
    setPaletteError('');
    try{const value=await control.readPalette();if(valid())setPalette(value);}
    catch(e){if(valid()){setPalette(undefined);setPaletteError((e as Error).message);}}
  };
  const loadView=async(valid:()=>boolean)=>{
    if(page!=='device'||role===3||!valid())return;
    setViewError('');inform('');
    try{const value=await control.readDisplay();if(valid())setView(value);}
    catch(e){if(valid()){setView(undefined);setViewError((e as Error).message);}}
  };
  useEffect(()=>{
    const id=++stamp.current;block(false);
    setView(undefined);setViewError('');inform('');setPalette(undefined);setPaletteError('');
    set(undefined);report(undefined);describe(undefined);fail('');dirty.current=false;
    if(!locked)void (async()=>{
      const value=await control.advanced(),version=control.state.revision;
      if(id!==stamp.current)return;
      rev.current=version;set(value);
      const info=await control.hardware();
      if(id===stamp.current)report(info);
      if(page==='connection'){const names=await control.layerNames();if(id===stamp.current)layerNames(names);}
      if(page==='device'||page==='connection'){const d=await control.diagnostics();if(id===stamp.current){describe(d);if(d.release>=15)await loadView(()=>id===stamp.current);
        if(d.release>=21)await loadPalette(()=>id===stamp.current);}}
    })().catch(e=>{if(id===stamp.current)fail(e.message);});
    return ()=>{stamp.current++;};
  },[control,locked,refresh,page,reload]);
  useEffect(()=>{if(busy){onBusyChange?.(true);return ()=>onBusyChange?.(false);}},[busy,onBusyChange]);
  const preview=page==='device' && role!==3 ? <ReceiverPreview role={role} large={!!((view??0)&2)} release={diag?.release} vivid={palette===undefined?(diag?.release??23)>=21:!!palette}/> : null;
  if(locked)return <><p className={muted}>请在键盘上解锁 Studio 后调整设置。</p>{preview}</>;
  if(!draft)return <><p role="status" className={muted}>{error||'正在读取配置…'} {error&&<button className={btn} onClick={()=>reread(n=>n+1)}>重读</button>}</p>{preview}</>;
  const edit=(part:Partial<Advanced>)=>{dirty.current=true;set({...draft,...part});tell('');fail('');};
  const run=async(job:(valid:()=>boolean)=>Promise<void>)=>{
    if(busy)return;const id=stamp.current;block(true);fail('');tell('');
    try{await job(()=>id===stamp.current);}catch(e){if(id===stamp.current)fail((e as Error).message);}
    finally{if(id===stamp.current)block(false);}
  };
  const changeView=(next:number)=>run(async valid=>{
    if(view===undefined||view===next||!diag||diag.release<15)return;
    inform('正在保存屏幕设置…');setViewError('');
    try{
      const result=await control.saveDisplay(next,view,valid);
      if(valid()){setView(result);inform(control.demo?'已更新演示。':'已保存到当前接收器。');}
    }catch(e){
      if(valid()){inform('');setView(undefined);setViewError((e as Error).message);}
    }
  });
  const changePalette=(next:number)=>run(async valid=>{
    if(palette===undefined||next===palette||!diag||diag.release<21||role===3)return;
    setPaletteError('');inform('正在切换配色…');
    try{
      const result=await control.savePalette(next,palette,valid);
      if(valid()){
        setPalette(result);
        inform(control.demo?'已更新演示。':(role===1?'Home':'Work')+' 已保存'+(result?(diag.release>=22?' Scanner ':'亮彩'):'经典')+'配色。');
      }
    }catch(e){
      if(valid()){inform('');setPalette(undefined);setPaletteError((e as Error).message);}
    }
  });
  const apply=()=>run(async valid=>{
    const {cpi,idle,sleep,brightness,dimAfter,dim,page:screen,ledMode,ledPower,color,auto,aliases,profileLayers}=draft;
    const patch=page==='cpi'?{cpi}:page==='led'?{ledMode,ledPower,color}:page==='connection'?{aliases,auto,profileLayers}:
        {idle,sleep,...(role!==3?{brightness,dimAfter,dim,page:screen}:{})};
    await control.updateAdvanced(patch,rev.current);
    if(!valid())return;
    dirty.current=false;rev.current=control.state.revision;
    tell(control.demo?'已应用到演示会话。':'当前配置已更新，请用顶部保存写入设备。');
    if(page!=='connection')report(undefined);
    await onChanged();
    if(!control.demo)await wait(950);
    if(valid()){const s=await control.hardware();if(valid())report(s);}
  });
  const act=(action:1|2|3,slot:number)=>run(async valid=>{
    if(pending||dirty.current)throw Error('请先应用并保存改动，或放弃改动后再切换。');
    const info=await control.hardware();if(!valid())return;
    if(status && (status.active!==info.active || status.paired!==info.paired)){report(info);throw Error('槽位状态已变化，请重新选择。');}
    const who='蓝牙 '+(slot+1)+(draft.aliases[slot]?' · '+draft.aliases[slot]:'');
    const title=['','切换到','断开','移除配对 · '][action]+who;
    if(!await ask.confirm({title,body:action===3?'此操作只删除当前主机槽位的配对。再次使用需重新配对，键盘左右手连接保持不变。':'若通过蓝牙配置，操作后可能需要重新连接 Studio。',ok:action===3?'继续移除':'确认',danger:action===3}) || !valid())return;
    if(action===3 && (await ask.prompt({title:'输入槽位编号 '+(slot+1)+' 确认移除',value:''}))!==String(slot+1))return;
    if(!valid())return;
    await control.profile(action,slot,info.token);
    if(!valid())return;
    tell('指令已提交。蓝牙断开后，请在当前主机重新连接。');
    await wait(control.demo?10:1400);
    if(!valid())return;
    const result=await control.hardware();if(!valid())return;
    report(result);
    if(result.result && result.result!==-115)throw Error('操作未完成，请重新检查当前槽位。');
    tell(result.result?'等待设备响应，请刷新状态。':'已重新读取蓝牙槽位。');
  });
  const check=(retry:boolean)=>run(async valid=>{
    const info=await control.hardware(retry);if(valid())report(info);
    if(page==='device'||page==='connection'){const d=await control.diagnostics();if(valid()){describe(d);if(d.release>=15)await loadView(valid);}}
    if(retry && !control.demo){await wait(1150);if(valid()){const v=await control.hardware();if(valid())report(v);}}
  });
  const number=(key:'idle'|'sleep'|'brightness'|'dimAfter'|'dim'|'ledPower',name:string,min:number,max:number)=>
    <label className="grid min-w-0 gap-1.5 text-sm">{name}
      <input className={field} type="number" inputMode="numeric" min={min} max={max} required value={Number.isNaN(draft[key])?'':draft[key]}
        onChange={e=>edit({[key]:e.target.valueAsNumber})}/></label>;
  return <form data-lism={page} className="min-w-0 space-y-4" onSubmit={e=>{e.preventDefault();void apply();}}>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      {control.demo&&<p className={muted}>离线演示使用模拟数据，不会操作实际设备。</p>}
      {page==='cpi'&&<>
        <h3 className="font-medium">传感器 CPI</h3>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!draft.cpi} onChange={e=>edit({cpi:e.target.checked?0:status?.cpi||1216})}/>沿用传感器启动值</label>
        {!!draft.cpi&&<div className="flex items-center gap-3"><input type="range" className="min-w-0 flex-1 accent-current" aria-label="硬件 CPI" min={608} max={4826} step={38} value={draft.cpi} onChange={e=>edit({cpi:+e.target.value})}/><output className="min-w-20 text-right font-mono">{draft.cpi} CPI</output></div>}
        <p className={muted}>PAW3222 支持 608–4826 CPI，步进 38。软件倍率会在传感器采样后叠加。{status?.cpi?' 当前回读 '+status.cpi+' CPI。':''}</p>
      </>}
      {page==='device'&&<>
        {diag&&<div className="space-y-2 border-b border-line pb-4">
          <h3 className="font-semibold">Studio R{diag.release} · 已运行 {Math.floor(diag.uptime/60)} 分钟</h3>
          <p className={muted}>启动原因 · {['外部复位','软件重启','电压过低','上电','看门狗','调试','安全事件','低功耗唤醒','处理器锁死'].filter((_,i)=>diag.reason&(1<<i)).join('、')||'硬件未报告'}
            {role!==3&&('　背光 · '+(diag.brightness<=100?diag.brightness+'%':'待确认'))}</p>
          <h3 className="pt-2 font-semibold">本次开机电量记录</h3>
          {diag.history.slice(0,role===1?4:2).map((h,i)=><details className="rounded-lg border border-line p-3 text-sm" key={i}>
            <summary className="cursor-pointer">{['左手','右手','JP19','CirclePad'][i]} · {h.samples.length?(h.online?'':'上次 ')+h.samples[0].pct+'%':'待上报'}</summary>
            <ol className="mt-2 grid gap-1">{h.samples.map((s,j)=><li key={j} className="flex items-center gap-2"><span className="w-24 text-muted">{s.age<60?'刚刚':Math.floor(s.age/60)+' 分钟前'}</span>
              <div className="h-1.5 flex-1 rounded-full bg-black/10"><div className="h-full rounded-full bg-emerald-500" style={{width:s.pct+'%'}}/></div>{s.pct}%</li>)}</ol>
          </details>)}
          <p className={muted}>每台设备保留最近 8 条上报记录，重启清空。</p>
        </div>}
        <h3 className="font-semibold">键盘电源</h3>
        <div className={grid}>{number('idle','空闲等待（秒）',10,3600)}{number('sleep','深度休眠（分钟）',0,1440)}</div>
        <p className={muted}>两只手分别计时。深度休眠默认 120 分钟，填 0 可停用。USB 供电时保持原有唤醒策略。</p>
        {role!==3&&<><div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-line pt-3"><h3 className="font-semibold">Prospector 屏幕</h3>{preview}</div>
          {diag&&<ProspectorView release={diag.release} flags={view} details={draft.page===1}
            palette={palette} changePalette={changePalette} paletteError={paletteError} retryPalette={()=>run(loadPalette)}
            demo={!!control.demo} change={changeView} error={viewError} info={notice} retry={()=>run(loadView)}/>}
          <div className={grid}>{number('brightness','背光亮度（%）',5,100)}{number('dimAfter','自动调暗（秒，0 关闭）',0,3600)}
          {number('dim','调暗后亮度（%）',0,draft.brightness)}
          <label className="grid gap-1.5 text-sm">默认页面<select className={field} value={draft.page} onChange={e=>edit({page:+e.target.value})}>
            <option value={0}>键盘状态</option><option value={1}>连接详情</option></select></label></div>
          <p className={muted}>按键可恢复背光。调暗亮度设为 0 时关闭背光。</p></>}
      </>}
      {page==='led'&&<>
        <div className={grid}><label className="grid gap-1.5 text-sm">指示灯模式<select className={field} value={draft.ledMode} onChange={e=>edit({ledMode:+e.target.value})}>
          <option value={0}>原有状态灯效</option><option value={1}>关闭指示灯</option><option value={2}>自选闪烁颜色</option>
        </select></label>{number('ledPower','指示灯亮度（%）',0,100)}</div>
        {draft.ledMode===2&&<div className="flex flex-wrap gap-2">{colors.slice(1).map((name,i)=>
          <button type="button" key={name} className={btn+' flex items-center gap-2 aria-pressed:ring-2'} aria-pressed={draft.color===i+1} onClick={()=>edit({color:i+1})}><span className="size-3 rounded-full border border-line" style={{background:swatches[i+1]}}/>{name}</button>)}</div>}
        <p className={muted}>沿用原有事件和闪烁时机。自选颜色会统一两只手的提示色，关闭后不再显示这些提示。</p>
      </>}
      {page==='connection'&&<>
        {diag&&<LinkView key={control.state.boot} control={control} initial={diag} paused={busy||locked}/>}
        <h3 className="font-semibold">主机配对</h3>
        <p className={muted}>当前键盘输出 · {diag?['未连接','USB','蓝牙'][diag.output]:'待确认'}。用 Device 层切换 USB 和蓝牙。</p>
        <p className={muted}>仅管理此设备的五个主机槽位。选择空槽后在电脑或手机上配对。备注保存在设备配置内。</p>
        {control.wiredConfig&&<p className={muted}>如需选择、断开或移除主机，请通过 BLE 连接并解锁。</p>}
        {draft.aliases.map((name,i)=><div key={i} className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          <div className="min-w-24 text-sm"><b>BLE {i+1}</b> {status?.active===i?'· 当前':''}<div className="text-xs text-muted">{!status?'未读取':status.online&(1<<i)?'已连接':status.paired&(1<<i)?'已配对':'空槽'}</div></div>
          <input aria-label={'槽位 '+(i+1)+' 备注'} placeholder="备注" className={field+' max-w-52 flex-[1_1_8rem]'} value={name} onChange={e=>edit({aliases:draft.aliases.map((v,j)=>j===i?e.target.value:v)})}/>
          <select className={field+' max-w-48'} aria-label={'槽位 '+(i+1)+' 自动换层'} value={draft.profileLayers[i]} onChange={e=>edit({profileLayers:draft.profileLayers.map((v,j)=>j===i?+e.target.value:v)})}>
            <option value={0}>保持当前层</option>
            {layers.map((l,k)=><option key={k} value={k+1}>连接后 · {l||'层 '+k}</option>)}
          </select>
          {status&&!control.wiredConfig&&<div className="flex gap-2">{status.active!==i&&<button className={btn} type="button" onClick={()=>act(1,i)}>选择</button>}
            {!!(status.online&(1<<i))&&<button className={btn} type="button" onClick={()=>act(2,i)}>断开</button>}
            {status.active===i&&!!(status.paired&(1<<i))&&<button type="button" className={btn+' text-red-500'} onClick={()=>act(3,i)}>移除配对</button>}</div>}
        </div>)}
        <label className="grid gap-2 text-sm">自动切换<select className={field} value={draft.auto} onChange={e=>edit({auto:+e.target.value})}>
          <option value={0}>记住上次选择</option>{draft.aliases.map((a,i)=><option key={i} value={i+1}>启动时优先 BLE {i+1} {a}</option>)}
          <option value={6}>超时后试用下一台已配对主机</option></select></label>
        <p className={muted}>启动优先只选择已配对的槽位。蓝牙意外超时后先等 4 秒，再尝试下一台 8 秒，失败则回到原槽。按槽位设置常用层可适配不同系统，空白第八层不参与自动切换。</p>
      </>}
      {page!=='connection'&&<p className={muted} role="status">{page!=='cpi'&&'左手 · '+confirmState(status?.left??0)+'　'}右手 · {confirmState(status?.right??0)}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={btn+' bg-text text-panel'}>{busy?'处理中…':page==='cpi'?'应用 CPI':'应用设置'}</button>
        <button className={btn} type="button" onClick={()=>check(false)}>刷新状态</button>
        {page!=='connection'&&<button className={btn} type="button" onClick={()=>check(true)}>重发至键盘</button>}
      </div>
    </fieldset>
    {note&&<p className={muted} role="status">{note}</p>}
    {error&&<p className="text-sm text-red-500" role="alert">{error} <button type="button" className="underline" onClick={()=>reread(n=>n+1)}>重新读取</button></p>}
  </form>;
}
