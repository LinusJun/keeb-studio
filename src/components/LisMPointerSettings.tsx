import {BallMotionPanel} from './BallMotion';
import {BallCalibration} from './BallCalibration';
import {useEffect, useRef, useState} from 'react';
import {LisMController} from '../lib/lism-session';
import {LisMAdvanced} from './LisMAdvanced';
import {axisText, parseAxis, validateLisMPointer, type LisMPointerControl, type LisMPointerOptions} from '../lib/lism-pointer';

export type LisMPointerSettingsProps = {
  control: LisMPointerControl;
  locked: boolean;
  refresh: number;
  onChanged: () => Promise<unknown>;
  onBusyChange?: (busy: boolean) => void;
};

/** Shared by the trackball tile and Modules page; apply to RAM, Save to persist. */
export function LisMPointerSettings({control, locked, refresh, onChanged, onBusyChange}: LisMPointerSettingsProps) {
  const [value, setValue] = useState<LisMPointerOptions | null>(null);
  const [x, setX] = useState('1'), [y, setY] = useState('1');
  const [appliedSwap,setAppliedSwap]=useState(false);
  const [measuring,setMeasuring]=useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const operation = useRef(0);
  useEffect(() => {
    ++operation.current;
    setBusy(false);
    return () => { ++operation.current; };
  }, [control, locked]);
  useEffect(() => {
    let live = true;
    setValue(null);
    setMessage('');
    if (!locked) void control.pointer().then(v => { if (live) {
      setX(axisText(v.numerator,v.denominator));
      setY(axisText(v.yNumerator??v.numerator,v.yDenominator??v.denominator));
      setAppliedSwap(!!v.swapXY);setValue(v);
    } }, e => { if (live) setMessage(e.message); });
    return () => { live = false; };
  }, [control, locked, refresh]);
  useEffect(() => {
    onBusyChange?.(busy||measuring);
    return () => onBusyChange?.(false);
  }, [busy, measuring, onBusyChange]);

  const apply = async () => {
    if (!value || locked || measuring || busy) return;
    const ticket = operation.current;
    setBusy(true); setMessage('');
    try {
      const [numerator,denominator]=x===axisText(value.numerator,value.denominator)?[value.numerator,value.denominator]:parseAxis(x);
      const yn=value.yNumerator??value.numerator,yd=value.yDenominator??value.denominator;
      const [yNumerator,yDenominator]=y===axisText(yn,yd)?[yn,yd]:parseAxis(y);
      const next={...value,numerator,denominator,yNumerator,yDenominator};
      validateLisMPointer(next);
      await control.setPointer(next);
      if (operation.current !== ticket) return;
      await onChanged();
      if (operation.current === ticket) setMessage(control.demo
        ? '已应用到本次演示。可在顶部保存或放弃，退出演示后重置。'
        : '已应用。点击顶部保存，断电后仍会保留。');
    } catch (e) {
      if (operation.current === ticket) setMessage((e as Error).message);
    } finally { if (operation.current === ticket) setBusy(false); }
  };
  return <div className="space-y-3">
    <h3 className="font-medium">轨迹球设置</h3>
    {control.demo && <p className="text-sm text-muted">演示设置：仅在本次演示中生效，不会写入设备。</p>}
    {locked ? <p className="text-sm text-muted">请先在键盘上解锁 Studio，再修改设置。</p>
      : !value ? <p role="status" className="text-sm text-muted">{message || '正在读取轨迹球设置…'}</p>
      : <>
        <form onSubmit={e => { e.preventDefault(); void apply(); }}>
          <fieldset disabled={busy||measuring} className="flex flex-wrap items-center gap-4">
            <div className="w-full min-w-0 space-y-3">
              <div className="grid min-w-0 grid-cols-2 gap-3">
                {([['X',x,setX],['Y',y,setY]] as const).map(([axis,v,update])=>
                  <label key={axis} className="min-w-0 text-sm">{axis} 轴倍率
                    <span className="mt-1 flex min-w-0 items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2">
                      <input aria-label={axis+' 轴倍率'} data-axis={axis.toLowerCase()} inputMode="decimal" className="min-w-0 flex-1 bg-transparent font-mono text-base" type="text" required maxLength={13} value={v} onChange={e=>{update(e.target.value);setMessage('');}}/>
                      <span className="text-muted">×</span>
                    </span>
                  </label>)}
              </div>
              <BallCalibration key={refresh} disabled={busy || measuring || !!value.swapXY!==appliedSwap}
                applied={{x:axisText(value.numerator,value.denominator),y:axisText(value.yNumerator??value.numerator,value.yDenominator??value.denominator)}}
                choose={a=>{setX(a.x);setY(a.y);setMessage('建议值已填入，点击「应用」后试用。');}}/>
              {Boolean(value.swapXY)!==appliedSwap&&<p className="text-sm text-muted">请先应用交换轴设置，再测量。</p>}
              <div className="flex flex-wrap gap-2 text-sm">
                <button type="button" className="rounded-lg border border-line px-3 py-2" onClick={()=>{setX('1');setY('1.83');setMessage('');}}>R7 侧置补偿</button>
                <button type="button" className="rounded-lg border border-line px-3 py-2" onClick={()=>{setX('1');setY('1');setMessage('');}}>恢复 1 倍</button>
              </div>
              <p className="text-sm leading-relaxed text-muted">R7 侧置预设为 X 1.00×、Y 1.83×。可填小数或分数，如 183/100。只调整指针移动，滚轮与硬件 CPI 保持不变。</p>
            </div>
            <label>Device 滚轮分母 <input className="w-16 rounded border border-line bg-panel p-1" type="number" min="1" max="1000" step="1" required value={value.scroll} onChange={e => setValue({...value, scroll: Number(e.target.value)})}/></label>
            <label><input type="checkbox" checked={!!value.swapXY} onChange={e => setValue({...value, swapXY: e.target.checked})}/> 交换 X / Y 轴后应用倍率（仅指针移动）</label>
            <label><input type="checkbox" checked={value.snap} onChange={e => setValue({...value, snap: e.target.checked})}/> 滚动方向锁定（Snap）</label>
            <button type="submit" className="rounded border border-line px-3 py-2">{busy ? '正在应用…' : '应用'}</button>
          </fieldset>
        </form>
        <p className="text-sm text-muted">Device 滚轮分母默认 16，越小越快。关闭 Snap 后允许水平和垂直同时滚动。修改时请松开按键。</p>
        {message && <p role="status" className="text-sm">{message}</p>}
        {control instanceof LisMController && <BallMotionPanel control={control} onBusy={setMeasuring} disabled={busy}/>}
      </>}
    {control instanceof LisMController && <div className="border-t border-line pt-4"><fieldset disabled={measuring}><LisMAdvanced page="cpi" control={control} locked={locked} refresh={refresh} onChanged={onChanged} onBusyChange={onBusyChange}/></fieldset></div>}
  </div>;
}
