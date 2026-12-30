import {useEffect,useRef,useState} from 'react';
import {lang} from '../lib/i18n';
import type {LisMController} from '../lib/lism-session';
import {packGamePair,type GamePair,type GameReply} from '../lib/game-hold';

const en=lang==='en';
type Props={control:LisMController; locked:boolean; blocked:boolean; mapped:{F:boolean;Z:boolean}; onBusy:(busy:boolean)=>void};
export function GameHoldPanel({control,locked,blocked,mapped,onBusy}:Props) {
  const [loaded,setLoaded]=useState<(GameReply & {release:number})|null>();
  const [draft,setDraft]=useState<GamePair>();
  const [message,setMessage]=useState(''),[error,setError]=useState('');
  const [retry,reload]=useState(0),[writing,setWriting]=useState(false);
  const gen=useRef(0),saving=useRef(false);
  useEffect(()=>{
    const ticket=++gen.current;
    setLoaded(undefined);setDraft(undefined);setError('');setMessage('');
    if(!locked)void control.gameHold().then(value=>{
      if(ticket===gen.current){setLoaded(value);setDraft(value?.settings);}
    }).catch(e=>{if(ticket===gen.current)setError((e as Error).message);});
    return ()=>{++gen.current;};
  },[control,locked,retry]);
  const dirty=!!loaded && !!draft && packGamePair(loaded.settings)!==packGamePair(draft);
  async function save(){
    if(!dirty||!draft||!loaded||locked||blocked||saving.current)return;
    const ticket=gen.current;
    saving.current=true;setWriting(true);onBusy(true);setError('');setMessage('');
    try{
      const readback=await control.saveGameHold(draft,loaded.settings);
      if(ticket===gen.current){
        setLoaded({...readback,release:loaded.release});setDraft(readback.settings);
        setMessage(control.demo?(en?'Applied in this demo only':'仅在本次演示中生效'):(en?'Saved and verified':'已保存并核对'));
      }
    }catch(e){if(ticket===gen.current)setError((e as Error).message);}
    finally{saving.current=false;setWriting(false);onBusy(false);}
  }
  const title=en?'Game · Double-tap hold':'Game 层双击续按';
  return <section data-game-hold="" className="min-w-0 rounded-xl border border-line bg-panel p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">{title}</h2>
      <span className="text-xs font-medium text-muted">{['','Home','Work',en?'Standalone right':'独立右手'][control.state?.role??0]}</span>
    </div>
    {locked?<p className="mt-2 text-sm text-muted">{en?'Unlock Studio to view settings.':'请解锁 Studio 后查看。'}</p>:
      loaded===null?<p className="mt-2 text-sm text-muted">{en?'Requires R12 or later. Upgrade this controller on the Device page.':'需 R12 或更新固件。请在「设备」中先升级当前主控。'}</p>:
      loaded && draft?<div className="mt-2 space-y-4">
        <p className="text-sm leading-relaxed text-muted">{loaded.release>=14
          ? (en?'Double-tap any plain F or Z on Game within 250 ms. The hold starts on the second press. A single press keeps the timer running. Double-tap again to restart.':'Game 层所有直接输出 F 或 Z 的按键都适用。250 毫秒内双击，从第二下起计时。续按期间单击不改变计时，再双击重新触发。')
          : (en?'Older firmware uses the original Game positions and cancels with one press. For both Z keys and repeat holds, install R14.':'当前旧固件按原键位判断，单击会取消。两个 Z 和连续双击需要 R14。')}</p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          {(['F','Z'] as const).map(key=>{
            const v=draft[key],label=key+(en?' hold':' 续按');
            const change=(next:typeof v)=>{setDraft({...draft,[key]:next});setMessage('');};
            return <fieldset key={key} data-game-key={key} className="min-w-0 rounded-xl border border-line bg-ground p-4" disabled={writing || blocked}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3"><kbd className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-xl font-semibold shadow-sm">{key}</kbd>
                  <span className="text-sm font-semibold tabular-nums">{(v.ms/1000).toFixed(1)} {en?'s':'秒'}</span></div>
                <button type="button" aria-label={label} role="switch" aria-checked={v.enabled} onClick={()=>change({...v,enabled:!v.enabled})}
                  className="flex min-h-11 shrink-0 items-center gap-2 text-xs">
                  {v.enabled?(en?'On':'开启'):(en?'Off':'关闭')}
                  <span className={'flex h-6 w-10 items-center rounded-full border p-0.5 '+(v.enabled?'justify-end border-text bg-text':'justify-start border-line bg-panel')}>
                  <span className={'size-4 rounded-full '+(v.enabled?'bg-ground':'bg-muted')} /></span>
                </button>
              </div>
              <input type="range" aria-label={label+(en?' duration':'时长')} aria-valuetext={(v.ms/1000).toFixed(1)+(en?' s':' 秒')} min={500} max={5000} step={100} value={v.ms}
                className="block h-10 w-full min-w-0 cursor-pointer accent-current" onChange={e=>change({...v,ms:e.currentTarget.valueAsNumber})} />
              <div className="flex items-center justify-between text-xs text-muted"><span>0.5 s</span><span>5.0 s</span></div>
              {!mapped[key]&&<p className="mt-2 text-sm text-accent-text">{en?'No matching plain key on Game.':'Game 层未映射此普通按键，续按暂不生效。'}</p>}
            </fieldset>;
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs leading-relaxed text-muted">{control.demo?(en?'Demo only. No hardware writes.':'仅演示，不写入设备。'):(en?'Saved separately on this controller.':'单独保存到当前主控，不随键位备份迁移。')}</span>
          <button type="button" data-game-save="" disabled={writing||blocked||!dirty} onClick={()=>void save()} className="min-h-11 rounded-lg bg-text px-4 py-2 text-sm font-medium text-ground disabled:opacity-45">
            {writing?(en?'Saving…':'保存中…'):(en?'Save hold settings':'保存续按设置')}
          </button>
        </div>
        <p role="status" className="text-sm">{message || (dirty?(en?'Unsaved. Save before leaving this page.':'尚未保存，请在离开本页前保存。'):'')}</p>
      </div>:!error?<p className="mt-2 text-sm text-muted">{en?'Reading…':'读取中…'}</p>:null}
    {error&&<div className="mt-2 flex flex-wrap items-center gap-2 text-sm"><span role="alert">{error}</span>
      <button type="button" className="underline" onClick={()=>reload(v=>v+1)} disabled={writing}>{en?'Reload':'重新读取'}</button></div>}
  </section>;
}
