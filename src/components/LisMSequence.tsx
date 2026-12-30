import {useEffect,useRef,useState} from 'react';
import type {AdvancedProps} from './LisMAdvanced';
import type {Sequence} from '../lib/lism-plus';
const keys=new Map<number,string>([
  ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890',(v,i)=>[i+4,v] as const),
  ...['Enter','Esc','Backspace','Tab','Space','-','=','[',']','\\','#',';',"'","\u0060",',','.','/','Caps Lock'].map((v,i)=>[i+40,v] as const),
  ...Array.from({length:12},(_,i)=>[i+58,'F'+(i+1)] as const),
  ...['Print Screen','Scroll Lock','Pause','Insert','Home','Page Up','Delete','End','Page Down','→','←','↓','↑'].map((v,i)=>[i+70,v] as const),
]);
const mods=['Ctrl','Shift','Alt','Win / ⌘','右 Ctrl','右 Shift','右 Alt','右 Win'];
const label=(key:number)=>key<=2000?key+' ms':((key&0x800000)?'按下 ':((key&0x400000)?'释放 ':''))+[...mods.filter((_,i)=>(key>>>24)&(1<<i)),keys.get(key&65535)??'HID '+(key&65535)].join(' + ');
const field='min-w-0 rounded-lg border border-line bg-panel px-3 py-2 text-sm';
const button=field+' disabled:opacity-40';
type Props=AdvancedProps & {dance:boolean;pick:number;select:(n:number)=>void;loaded:(names:string[])=>void};
export function LisMSequence({control,dance,pick,select,loaded,refresh,locked,onChanged,onBusyChange}:Props){
  const [slots,hydrate]=useState<Sequence[]>(),[s,edit]=useState<Sequence>(),[code,key]=useState(4),[mask,modify]=useState(0);
  const [delay,pause]=useState(100),[busy,block]=useState(false),[msg,note]=useState(''),[error,fail]=useState('');
  const base=dance?4:0,idx=base+pick,kind=dance?'多次轻点':'宏',max=dance?4:control.state?.size===11424?64:12;
  const [selected,selectStep]=useState<number|null>(null);
  const revision=useRef(0),operation=useRef(0);
  useEffect(()=>{
    const ticket=++operation.current;block(false);selectStep(null);modify(0);hydrate(undefined);edit(undefined);fail('');
    if(!locked)control.advanced().then(a=>{
      if(operation.current!==ticket)return;
      revision.current=control.state.revision;
      hydrate(a.slots);edit(a.slots[idx]);loaded(a.slots.slice(base,base+4).map((q,i)=>q.steps.length?q.name||kind+' '+(i+1):''));
    },e=>{if(operation.current===ticket)fail(e.message);});
    return ()=>{operation.current++;};
  },[control,dance,idx,refresh,locked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{if(busy){onBusyChange?.(true);return ()=>onBusyChange?.(false);}},[busy,onBusyChange]);
  if(!s||!slots)return <p role="status">{error||'正在读取动作…'}</p>;
  const set=(v:Partial<Sequence>)=>{edit({...s,...v});note('');fail('');};
  const editStep=(i:number)=>{
    if(selected===i){selectStep(null);modify(0);return;}
    const v=s.steps[i];selectStep(i);
    if(v<=2000){modify(0);pause(v);return;}
    modify(v>>>24);key(v&65535);
  };
  const put=(value:number)=>{
    if(selected===null)set({steps:[...s.steps,value]});
    else set({steps:s.steps.map((v,j)=>j===selected?value:v)});
    selectStep(null);modify(0);
  };
  const save=async()=>{
    if(busy)return;const ticket=operation.current;block(true);fail('');
    try {
      const next=slots.map((v,i)=>i===idx?s:v);
      await control.updateAdvanced({slots:next},revision.current);
      if(ticket!==operation.current)return;
      revision.current=control.state.revision;hydrate(next);
      loaded(next.slice(base,base+4).map((q,i)=>q.steps.length?q.name||kind+' '+(i+1):''));
      note(s.steps.length?'已应用。点上方键盘分配动作，再用顶部保存。':'已清空此槽，并解除八层键位和组合键对它的引用。请在顶部保存。');
      await onChanged();
    }catch(e){if(ticket===operation.current)fail((e as Error).message);}finally{if(ticket===operation.current)block(false);}
  };
  return <fieldset data-lism={dance?'dance':'macro'} disabled={busy||locked} className="min-w-0 space-y-4 rounded-xl border border-line bg-panel p-4 text-sm">
    <div className="flex flex-wrap gap-2">{slots.slice(base,base+4).map((v,i)=>
      <button key={i} type="button" className={button+' aria-pressed:bg-text aria-pressed:text-panel'} aria-pressed={pick===i} onClick={()=>{select(i);note('');}}>{i+1} · {v.name||kind}</button>)}</div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1">{kind}名称<input className={field} value={s.name} onChange={e=>set({name:e.target.value})} placeholder="最多 15 个 UTF-8 字节"/></label>
      <label className="grid gap-1">{dance?'连续轻点窗口':'步骤间隔'}（毫秒）<input className={field} type="number" min={dance?80:10} max={1000} value={s.interval||''} onChange={e=>set({interval:+e.target.value})}/></label>
    </div>
    <p className="leading-relaxed text-muted">{dance?'依次添加轻点 1、2、3、4 次时的输出。达到最后一项时立即触发。':max===64?'最多 64 步。按下后可等待或轻点其他键，最后用相同按键和修饰键释放。':'最多 12 步，支持轻点或等待。'}</p>
    <p className="text-xs leading-relaxed text-muted">{selected===null?'点击已有步骤可单独替换，使用 ↑ 调整顺序。':'正在编辑第 '+(selected+1)+' 项，再次点击该项可取消。'}</p>
    <ol className="grid gap-2">{s.steps.map((v,i)=><li key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-black/5 p-2">
      <span className="text-muted">{dance?(i+1)+' 次':i+1}</span><button type="button" className="min-w-20 flex-1 rounded-md px-2 py-1 text-left font-medium aria-pressed:bg-text aria-pressed:text-ground" aria-pressed={selected===i} onClick={()=>editStep(i)}>{label(v)}</button>
      <button type="button" className={button} disabled={!i} aria-label={'上移第 '+(i+1)+' 项'} onClick={()=>{selectStep(null);const a=s.steps.slice();[a[i],a[i-1]]=[a[i-1],a[i]];set({steps:a});}}>↑</button>
      <button type="button" className={button} onClick={()=>{selectStep(null);set({steps:s.steps.filter((_,j)=>j!==i)});}}>移除</button>
    </li>)}</ol>
    <div className="flex flex-wrap items-center gap-2">
      {mods.map((m,i)=><button className={button+' aria-pressed:bg-text aria-pressed:text-panel'} aria-pressed={!!(mask&(1<<i))} type="button" key={m} onClick={()=>modify(mask^(1<<i))}>{m}</button>)}
      <select className={field} aria-label="输出按键" value={code} onChange={e=>key(+e.target.value)}>{!keys.has(code)&&<option value={code}>HID {code}</option>}{[...keys].map(([n,v])=><option key={n} value={n}>{v}</option>)}</select>
      <button type="button" disabled={selected===null&&s.steps.length>=max} className={button} onClick={()=>put(((mask<<24)|0x70000|code)>>>0)}>{selected===null?"添加按键":"替换为按键"}</button>
      {max===64&&[0x800000,0x400000].map(v=><button key={v} type="button" disabled={selected===null&&s.steps.length>=max} className={button} onClick={()=>put(((mask<<24)|v|0x70000|code)>>>0)}>{selected===null?'添加':'替换为'}{v===0x800000?'按下':'释放'}</button>)}
    </div>
    {!dance&&<div className="flex flex-wrap items-center gap-2"><input className={field+' w-24'} aria-label="等待毫秒数" type="number" min="1" max="2000" value={delay||''} onChange={e=>pause(+e.target.value)}/> ms
      <button className={button} type="button" disabled={(selected===null&&s.steps.length>=max)||delay<1||delay>2000||!Number.isInteger(delay)} onClick={()=>put(delay)}>{selected===null?"添加等待":"替换为等待"}</button></div>}
    <div className="flex flex-wrap gap-3"><button type="button" className={button+' bg-text text-panel'} onClick={save}>应用{kind}</button>
      <button className={button} type="button" onClick={()=>{selectStep(null);modify(0);set({name:'',steps:[]});}}>清空步骤</button></div>
    {msg&&<p role="status">{msg}</p>}{error&&<p role="alert" className="text-red-500">{error}</p>}
  </fieldset>;
}
