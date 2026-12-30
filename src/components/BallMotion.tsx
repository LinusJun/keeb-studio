import {useEffect,useRef,useState} from 'react';
import type {LisMController} from '../lib/lism-session';
import {packMotion,type BallMotion,type BallSnapshot} from '../lib/ball-motion';
import {LEVELS,ROUNDS,angleWith,drawn,roundsOf,strokesOf,tune,turned,wrongWay,type Axis,type Move,type Tuned} from '../lib/ball-tune';
import {lang} from '../lib/i18n';

const en=lang==='en';
const text=(zh:string,us:string)=>en?us:zh;
const labels=en?['Off','Weak','Medium','Strong']:['关闭','弱','中','强'];
const button='rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50';
const pause=(ms:number)=>new Promise(resolve=>window.setTimeout(resolve,ms));
type Progress={axis:Axis;count:number;lines:number[][][];waiting?:boolean};
type Props={control:LisMController;disabled:boolean;onBusy:(active:boolean)=>void};
function Trace({progress:p}:{progress:Progress}){
  const vertical=p.axis==='v';
  let radius=1;
  for(const line of p.lines)for(const [x,y] of line)radius=Math.max(radius,Math.abs(x),Math.abs(y));
  const scale=48/radius;
  return <div className="space-y-2" data-motion-axis={p.axis} aria-live="polite">
    <div className="flex justify-between gap-2 font-medium">
      <span>{vertical?text('第一步 · 上下往返','Step 1 · Up and down'):text('第二步 · 左右往返','Step 2 · Side to side')}</span>
      <span className="tabular-nums">{p.count} / {ROUNDS[p.axis]}</span>
    </div>
    <svg aria-hidden="true" className="h-32 w-full rounded-lg bg-ground" viewBox="-130 -60 260 120">
      <path d={vertical?'M0 -54V54m-5 -6 5 6 5 -6M-5 -48l5 -6 5 6':'M-54 0H54m-6 -5 6 5 -6 5M-48 -5l-6 5 6 5'}
          stroke="currentColor" opacity=".5" fill="none" strokeDasharray="3 2"/>
      {p.lines.map((line,i)=><polyline key={i} stroke="currentColor" fill="none" strokeWidth="1.5" opacity=".55"
        className="text-sky-600 dark:text-sky-300" points={line.map(([x,y])=>x*scale+','+y*scale).join(' ')}/>)}
    </svg>
    <div className="flex gap-1">{Array.from({length:ROUNDS[p.axis]},(_,i)=><span key={i}
      className={'h-1 flex-1 rounded-full '+(p.count>i?'bg-sky-500':'bg-line')}/>)}</div>
  </div>;
}

export function BallMotionPanel({control,disabled,onBusy}:Props) {
  const [saved,saveSnapshot]=useState<BallSnapshot|null>(null);
  const [value,setValue]=useState<BallMotion>({angle:0,strength:0});
  const [busy,setBusy]=useState(false), [reload,readAgain]=useState(0);
  const [progress,show]=useState<Progress|null>(null);
  const [report,result]=useState<Tuned|null>(null);
  const [message,say]=useState('');
  const [older,legacy]=useState(false);
  const cancel=useRef<(()=>void)|null>(null), proceed=useRef(false);
  const generation=useRef(0);
  useEffect(()=>{onBusy(busy);return ()=>onBusy(false);},[busy,onBusy]);
  useEffect(()=>{
    const ticket=++generation.current;
    cancel.current=null;saveSnapshot(null);legacy(false);say('');result(null);setBusy(false);show(null);
    void control.readMotion().then(v=>{
      if(ticket!==generation.current)return;
      if(!v){legacy(true);return;}
      saveSnapshot(v);setValue({angle:v.angle,strength:v.strength});
    },e=>{if(ticket===generation.current)say(e.message);});
    const stop=()=>cancel.current?.();
    const visibility=()=>{if(document.hidden)stop();};
    window.addEventListener('pagehide',stop);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{++generation.current;stop();window.removeEventListener('pagehide',stop);document.removeEventListener('visibilitychange',visibility);};
  },[control,reload]);
  const edit=(v:BallMotion)=>{setValue(v);result(null);say('');};
  const persist=async()=>{
    if(!saved||disabled||busy)return;
    const ticket=generation.current, valid=()=>generation.current===ticket;
    setBusy(true);say('');
    try {
      const check=await control.saveMotion(value,saved,valid);
      if(valid()){
        saveSnapshot(check);result(null);
        say(control.demo?text('已保存到本次演示。','Saved in this demo.'):text('已保存到当前主控并回读确认。','Saved and verified on this controller.'));
      }
    }catch(e){if(valid())say((e as Error).message);}
    finally{if(valid())setBusy(false);}
  };
  const measure=async()=>{
    if(!saved||disabled||busy||cancel.current)return;
    const ticket=generation.current;
    let live=true;
    const valid=()=>live&&ticket===generation.current;
    const token=crypto.getRandomValues(new Uint32Array(1))[0]||1;
    cancel.current=()=>{live=false;};
    proceed.current=false;
    setBusy(true);result(null);say('');show({axis:'v',count:0,lines:[]});
    const directions:Record<Axis,Move[]>={v:[],h:[]};
    const startAngle=value.angle;
    try {
      for(const axis of ['v','h'] as const){
        if(!valid())return;
        show({axis,count:0,lines:[]});
        await control.measureBall(25,token,saved,0,valid);
        const start=performance.now(), samples:Move[]=[];
        let idle=0,backlog=false;
        while(valid()){
          await pause(backlog?0:100);
          if(!valid())return;
          if(performance.now()-start>110000||samples.length>10500)
            throw Error(text('测量超时，请用连续、较长的行程重试。','Measurement timed out. Try longer, continuous rolls.'));
          const {moves,remaining}=await control.measureBall(26,token,saved,samples.at(-1)?.[0]??0,valid);
          if(!valid())return;
          backlog=remaining>0;
          if(!moves.length&&++idle<4)continue;
          if(moves.length)idle=0;
          if(idle>4)continue;
          samples.push(...moves);
          // Drain the device queue before drawing a long trace. A delayed
          // render must not block the next batch of up to 48 records.
          if(backlog)continue;
          const d=turned(samples,startAngle);
          if(wrongWay(axis==='v'?d:d.map(([t,x,y])=>[t,y,x] as Move)))
            throw Error(text('滚动方向与提示不符。请检查交换轴和旋转角度后重试。','Unexpected direction. Check Swap X/Y and rotation, then try again.'));
          const strokes=strokesOf(d,axis);
          const count=Math.min(ROUNDS[axis],idle?Math.floor(strokes.length/2):roundsOf(d,axis,strokes));
          const lines=drawn(d,axis,strokes.slice(-12));
          show({axis,count,lines});
          if(count>=ROUNDS[axis]){
            directions[axis]=d;
            if(axis==='v'){
              show({axis,count,lines,waiting:true});
              // R26 START resets the queue even after the capture lease expires.
              // On wired receivers there is no need to drain or renew a capture
              // while waiting for the user. Both axes always start with op 25.
              while(valid()&&!proceed.current){
                await pause(control.wiredConfig?100:250);
                if(!control.wiredConfig&&valid()&&!proceed.current)
                  await control.measureBall(26,token,saved,0,valid);
              }
            }
            break;
          }
        }
      }
      if(!valid())return;
      const recommendation=tune(directions.v,directions.h);
      if(!recommendation)throw Error(text('轨迹过短或偏角不一致，请沿同一方向均匀往返再试。','Rolls were too short or inconsistent. Try steady strokes.'));
      result(recommendation);
      setValue({angle:angleWith(startAngle,recommendation.turn,false),strength:recommendation.strength});
    }catch(e){
      if(valid()){
        const code=(e as {code?:unknown}).code;
        const interrupted=code==='CAPTURE_TIMEOUT'||code===-139||code===-75||code===-116||code===-133;
        say(interrupted?text('校准数据中断，本次未保存。请点击「自动设置」重新测量。','Calibration was interrupted. Nothing was saved. Select Auto setup to measure again.'):(e as Error).message);
      }
    }finally{
      try{await control.measureBall(27,token,saved);}catch{/* Firmware also expires abandoned captures. */}
      if(generation.current===ticket){
        if(!live)say(text('测量已取消，未写入设备。','Cancelled without writing.'));
        setBusy(false);show(null);cancel.current=null;
      }
    }
  };
  const updated=saved&&packMotion(saved)!==packMotion(value);
  const changeAngle=(angle:number)=>edit({...value,angle:Math.max(-180,Math.min(180,Math.round(angle)))});
  return <section data-motion-panel="" className="space-y-3 rounded-xl border border-line p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-medium">{text('运动方向与垂直校正','Direction & vertical correction')}</h4>
      {saved&&<span className="text-xs text-muted">{text('已保存','Saved')} · {saved.angle}° · {labels[LEVELS.indexOf(saved.strength)]}</span>}
    </div>
    {older?<p className="text-muted">{text('升级当前主控到 R24 后可调整方向和垂直校正。','Update this controller to R24 to enable motion tuning.')}</p>
    :!saved&&!message?<p role="status">{text('正在读取方向设置…','Reading motion settings…')}</p>
    :saved&&<>
      {progress?<div className="space-y-3">
        <Trace progress={progress}/>
        <p className="text-muted">{progress.waiting?text('上下测量完成。准备好后，开始左右滚动。','Vertical rolls complete. Continue when ready.'):
          control.demo?text('正在回放 19 mm 轨迹球样本。','Replaying a 19 mm trackball sample.'):
          text('请用轨迹球沿箭头做较长、均匀的往返运动。指针到达屏幕边缘也可以继续。','Roll steadily in both directions along the arrow. Keep rolling even at the screen edge.')}</p>
        <div className="flex flex-wrap gap-2">
          {progress.waiting&&<button type="button" data-motion-next="" className={button+' bg-text text-panel'} onClick={()=>{proceed.current=true;}}>{text('开始左右测量','Start horizontal rolls')}</button>}
          <button type="button" data-motion-cancel="" className={button} onClick={()=>cancel.current?.()}>{text('取消测量','Cancel')}</button>
        </div>
      </div>:<fieldset disabled={busy||disabled} className="min-w-0 space-y-4">
        <p className="leading-relaxed text-muted">{text('向上或向下滚动时，减少指针向两侧弯曲。只校正指针，保留滚轮设置。','Reduce sideways bow on vertical strokes. Scrolling stays unchanged.')}</p>
        <div className="grid min-w-0 grid-cols-4 gap-1.5" role="group" aria-label={text('垂直运动校正','Vertical correction')}>
          {LEVELS.map((strength,i)=><button type="button" key={strength} data-strength={strength}
            aria-pressed={strength===value.strength} onClick={()=>edit({...value,strength})}
            className={'min-w-0 rounded-lg border border-line py-2 '+(strength===value.strength?'bg-text text-panel':'')}>
            {labels[i]}<span className="block text-xs tabular-nums opacity-75">{strength}%</span>
          </button>)}
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2"><span>{text('旋转角度','Rotation')}</span>
            <span className="text-muted">{text('正值为顺时针','Positive turns clockwise')}</span></div>
          <div className="flex items-center gap-2">
            <button type="button" aria-label={text('逆时针 1 度','1° counterclockwise')} className={button} onClick={()=>changeAngle(value.angle-1)}>−</button>
            <input type="range" min="-180" max="180" step="1" className="min-w-0 flex-1" value={value.angle} data-motion-angle=""
              aria-label={text('旋转角度','Rotation')} onChange={e=>changeAngle(e.target.valueAsNumber)}/>
            <button type="button" aria-label={text('顺时针 1 度','1° clockwise')} className={button} onClick={()=>changeAngle(value.angle+1)}>+</button>
            <output className="w-12 text-right font-medium tabular-nums">{value.angle>0?'+':''}{value.angle}°</output>
          </div>
        </div>
        {report&&<div role="status" data-motion-result="" className="rounded-lg bg-ground p-3 leading-relaxed">
          <strong>{text('建议已填入','Suggested settings')} · {value.angle}° · {labels[LEVELS.indexOf(value.strength)]}</strong>
          <p>{text('样本垂直弯曲率估算','Estimated vertical bow')} {report.before.toFixed(1)}% → {report.after.toFixed(1)}%</p>
          <p>{text('核对后点击下方保存。','Review and save below.')}</p>
        </div>}
        <p className="leading-relaxed text-muted">{control.demo?text('演示使用 19 mm 实测样本，不读取你的轨迹球。','Demo uses a recorded 19 mm sample.'):
          text('自动设置会读取当前主控已应用的倍率。松开按键，在 Base 层上下往返 8 次，再左右往返 6 次。','Auto setup uses the applied gains. Release all keys on Base. Roll up and down 8 times, then side to side 6 times.')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-motion-start="" className={button} onClick={()=>void measure()}>{text('自动设置','Auto setup')}</button>
          <button type="button" className={button} onClick={()=>edit({angle:0,strength:0})}>{text('恢复默认','Defaults')}</button>
          <button type="button" data-motion-save="" className={button+' bg-text text-panel'} disabled={!updated} onClick={()=>void persist()}>
            {busy?text('正在保存…','Saving…'):text('保存方向校正','Save motion')}</button>
        </div>
        <p className="text-xs leading-relaxed text-muted">{text('角度和校正强度单独保存。Home、Work 和独立右手分别设置。','Save these settings separately for Home, Work and the standalone right half.')}</p>
      </fieldset>}
    </>}
    {message&&<div className="flex items-center justify-between gap-2">
      <p role="status" className="break-words">{message}</p>
      <button type="button" disabled={busy||disabled} className={button+' shrink-0'} onClick={()=>readAgain(n=>n+1)}>{text('重读','Reload')}</button>
    </div>}
  </section>;
}
