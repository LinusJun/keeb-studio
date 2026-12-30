import {useEffect,useRef,useState} from 'react';
import {circleEstimate,type Motion,type Axes} from '../lib/ball-calibration';
import {lang} from '../lib/i18n';
const en=lang==='en';
const button='rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50';

export function BallCalibration({applied,choose,disabled}:{
  applied:Axes;choose:(a:Axes)=>void;disabled:boolean;
}){
  const [active,start]=useState(false), [track,setTrack]=useState<Motion[]>([]);
  const box=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!active)return;
    const el=box.current;
    if(!el)return;
    const samples:Motion[]=[];
    let frame=0;
    function move(e:PointerEvent){
      if(e.pointerType!=='mouse'||(!e.movementX&&!e.movementY))return;
      if(samples.length>=2000){start(false);setTrack([...samples]);return;}
      samples.push({x:e.movementX,y:e.movementY});
      if(!frame)frame=requestAnimationFrame(()=>{setTrack([...samples]);frame=0;});
    }
    const finish=()=>start(false);
    const lock=()=>{if(document.pointerLockElement!==el)finish();};
    el.addEventListener('pointermove',move);
    window.addEventListener('blur',finish);
    document.addEventListener('pointerlockchange',lock);
    const timeout=window.setTimeout(finish,30000);
    return ()=>{
      clearTimeout(timeout);cancelAnimationFrame(frame);
      el.removeEventListener('pointermove',move);
      window.removeEventListener('blur',finish);
      document.removeEventListener('pointerlockchange',lock);
      if(document.pointerLockElement===el)document.exitPointerLock();
    };
  },[active]);
  useEffect(()=>{if(disabled)start(false);},[disabled]);
  const suggested=circleEstimate(track,applied);
  let x=0,y=0,mx=0,my=0,nx=0,ny=0;
  const points=track.map(m=>{
    x+=m.x;y+=m.y;mx=Math.max(mx,x);my=Math.max(my,y);nx=Math.min(nx,x);ny=Math.min(ny,y);
    return [x,y];
  });
  const k=130/Math.max(1,mx-nx,my-ny);
  const path=points.map(([a,b])=>[150+(a-(mx+nx)/2)*k,80+(b-(my+ny)/2)*k].join(',')).join(' ');
  return <details className="rounded-xl border border-line p-3 text-sm" onToggle={e=>{if(!e.currentTarget.open)start(false);}}>
    <summary className="cursor-pointer font-medium">{en?'Calibrate by rolling circles':'画圈校准横纵比例'}</summary>
    <div className="mt-3 space-y-3">
      <p className="text-muted">{en?'Use the connected trackball only. Trace several small circles in the box at a steady speed. The result reflects the host pointer settings.':'请用已连接的轨迹球在框内匀速画几个小圆，避开边缘。测量包含系统指针加速，结果仅供参考。触屏滑动不会计入。'}</p>
      <div ref={box} className="rounded-lg bg-ground" data-circle-box="">
        <svg viewBox="0 0 300 160" className="h-40 w-full" aria-hidden="true">
          <circle cx={150} cy={80} r={65} stroke="currentColor" fill="none" strokeDasharray="4 4" opacity=".28"/>
          <polyline points={path} fill="none" stroke="var(--combo-text)" strokeWidth={2}/>
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className={button} type="button" aria-pressed={active} disabled={disabled} onClick={()=>{
          if(active){start(false);return;}
          setTrack([]);start(true);
        }}>{active?(en?'Stop':'结束测量'):(en?'Measure':'开始测量')}</button>
        {active && !window.LisMNative && 'requestPointerLock' in HTMLElement.prototype &&
          <button type="button" className={button} onClick={async()=>{
            try{await box.current?.requestPointerLock();}catch{/* In-box movement remains available. */}
          }}>{en?'Capture cursor · Esc to exit':'锁定指针 · Esc 退出'}</button>}
        <span className="tabular-nums text-muted">{track.length} {en?'samples':'个样本'}</span>
      </div>
      {!active&&track.length>0&&(suggested?
        <button type="button" className={button} disabled={disabled} onClick={()=>choose(suggested)}>
          {en?'Use suggestion':'填入建议值'} · X {suggested.x}× / Y {suggested.y}×</button>:
        <p className="text-muted">{en?'Please trace more complete circles and try again.':'没有足够的双向运动数据，请多画几个完整的圆。'}</p>)}
      <p className="text-muted">{en?'Uses applied factors. Apply first to test any new values.':'按已应用的倍率测量。填入建议值后仍需点击「应用」，确认手感后再保存。'}</p>
    </div>
  </details>;
}
