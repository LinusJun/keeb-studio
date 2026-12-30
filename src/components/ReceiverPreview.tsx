import {useId, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {lang} from '../lib/i18n';
import './ReceiverPreview.css';
import {PaletteChoices} from './ProspectorView';
import {CLIENT_RELEASE} from '../lib/client-release';

const en = lang === 'en';
const layers = [['2','Nav','#7fd6ff','#79d9ff','#6bcf7f'],['3','Mark','#ff9ecf','#ffdb38','#4d96ff'],['4','Device','#48efdd','#37ffcc','#b19cd9']];

function Player({initial, vivid, release, large, dismiss}:{release:number; large:boolean; initial:'Home'|'Work'; vivid:boolean; dismiss:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [receiver, select] = useState(initial);
  const [palette, choose] = useState(Number(vivid));
  const [motion, animate] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [take, restart] = useState(0);
  const [failed, fail] = useState(false);
  const playing = motion && !failed;
  const scanner=release>=22;
  // A connected receiver may run an older palette than the app bundles.
  const version = release>=30 ? 30 : release>=29 ? 29 : palette ? (release >= 23 ? 23 : scanner ? 22 : 21) : 20;
  const variant=version>=29 ? (palette?'':'-classic')+(large?'-19':'') : '';
  const prefix=import.meta.env.BASE_URL+'prospector/'+receiver.toLowerCase()+'-r'+version+variant+'.';
  const highlights:Record<string,string>={'2':'#93e798','3':'#78bbff','4':'#c5abff'};
  const src = prefix+(playing?'gif':'png')+(take?'?play='+take:'');
  useLayoutEffect(() => {
    const node = dialog.current!;
    if(!node.open) node.showModal();
    window.LisMNative?.setPreviewOpen?.(true);
    return () => window.LisMNative?.setPreviewOpen?.(false);
  }, []);
  const play = () => {fail(false); animate(true); restart(n=>n+1);};
  return <dialog ref={dialog} aria-labelledby={title} data-receiver-preview onClose={dismiss}
    onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}
    className="lism-preview m-auto rounded-2xl border border-line bg-panel text-text shadow-2xl backdrop:bg-black/50">
    <div>
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div>
          <h2 id={title} className="text-base font-bold">{en?'Prospector display':'Prospector 屏幕动画'}</h2>
          <div className="mt-0.5 text-xs text-muted">R{version} {en?'simulation':'模拟演示'} · 280 × 240</div>
        </div>
        <button type="button" data-preview-close className="inline-flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-ground"
          aria-label={en?'Close':'关闭'} onClick={()=>dialog.current?.close()}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <div className="lism-preview-body">
        <div className="lism-preview-panel">
          <div className="lism-preview-frame">
            <img key={src} src={src} onError={()=>{if(playing)fail(true);}} width={280} height={240}
              alt={receiver+(en?' keyboard layout with key and layer highlights':' 接收器键位与切层高亮模拟')}/>
          </div>
        </div>
        <div className="lism-preview-controls">
          <div className="flex gap-1 rounded-xl bg-ground p-1" role="group" aria-label={en?'Preview receiver':'预览接收器'}>
            {(['Home','Work'] as const).map(item=><button key={item} type="button" data-receiver={item}
              className={'min-h-10 flex-1 rounded-lg text-sm font-semibold '+(receiver===item?'bg-text text-ground':'text-muted')}
              aria-pressed={receiver===item} onClick={()=>{if(receiver!==item){select(item);fail(false);restart(n=>n+1);}}}>{item}</button>)}
          </div>
          <PaletteChoices scanner={scanner} value={palette} preview onSelect={value=>{choose(value);fail(false);restart(n=>n+1);}}/>
          <p className="text-center text-xs text-muted" aria-live="polite">
            {en?'Preview only · ':'仅预览 · '}
            {receiver==='Home'?(en?'Three battery rings · USB example':'三组电量环 · USB 输出示例'):(en?'Two battery rings · BLE example':'两组电量环 · BLE 输出示例')}
          </p>
          <div className="flex items-center justify-evenly gap-2 py-1">
            {layers.map(([n,name,classic,bright,soft])=><span key={n} className="inline-flex items-center gap-1.5 text-xs font-medium">
              <b className="flex size-5 items-center justify-center rounded-md bg-[#101926] text-[13px]" style={{color:version>=29?highlights[n]:palette?(scanner?soft:bright):classic}}>{n}</b>{name}
            </span>)}
          </div>
          <p className="text-center text-xs leading-relaxed text-muted">{version>=30?(en?'Corner numbers show hold layers. Pressing a key lights it and its center preview. The colored number at bottom right shows the selected Bluetooth profile.':'键帽角标表示长按层。按键与中央弹字同步高亮，右下角的彩色数字表示选中的蓝牙槽位。'):version>=29?(en?'Hold to open the layer in the top right. Key presses light up in the layer color and briefly appear in the center.':'右上角数字表示长按进入的层。按下时按层着色，中央短暂显示键名。'):(en?'A corner number shows the layer opened by holding the key.':'左下角的数字表示长按进入的层。')}</p>
          {failed&&<p role="status" className="text-xs text-muted">{en?'Showing a still. Try playing again.':'已切到静帧，可重新播放。'}</p>}
          <div className="flex gap-2">
            <button type="button" data-preview-motion className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line text-sm font-medium"
              onClick={()=>playing?animate(false):play()}>
              <svg aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" viewBox="0 0 20 20">
                {playing?<><rect x="2" y="3" width="16" height="14" rx="2"/><path d="m3 15 5-6 3 3 2-2 4 5"/><circle cx="13" cy="7" r="1" fill="currentColor"/></>:<path d="M5 3v14l11-7Z" fill="currentColor"/>}
              </svg>
              {playing?(en?'Still frame':'查看静帧'):(en?'Play GIF':'播放动画')}
            </button>
            <button type="button" data-preview-replay className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line text-sm font-medium" onClick={play}>
              <svg aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 20 20">
                <path d="M3 8a7 7 0 1 1 .4 5M3 3v5h5"/></svg>
              {en?'Replay':'重新播放'}
            </button>
          </div>
        </div>
      </div>
    </div>
  </dialog>;
}

/** A local viewer only. No controller, form submit, USB or BLE exchange. */
export function ReceiverPreview({role=1,vivid=true,release=CLIENT_RELEASE,large=false}:{large?:boolean;role?:number;vivid?:boolean;release?:number}) {
  const [open, show]=useState(false);
  return <>
    <button type="button" data-preview-open aria-haspopup="dialog" className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-medium text-text hover:underline"
      onClick={()=>show(true)}>
      <svg aria-hidden="true" viewBox="0 0 22 18" width="20" height="18" fill="none" stroke="currentColor" strokeWidth="1.5">
        <rect x="1" y="1.5" width="20" height="15" rx="4"/><path d="M9 5.6v6.8l5-3.4-5-3.4Z" strokeLinejoin="round" fill="currentColor"/>
      </svg>
      {en?'Screen animation':'屏幕动画'}
    </button>
    {open && createPortal(<Player release={release} large={large} vivid={vivid} initial={role===2?'Work':'Home'} dismiss={()=>show(false)}/>, document.body)}
  </>;
}
