import {lang} from '../lib/i18n';

const en=lang==='en';
const paletteOptions=(scanner:boolean)=>[
  {value:0,label:en?'Classic':'经典',colors:['#253446','#d9e6fa','#44f2ce','#ffc633','#7f8197']},
  scanner ? {value:1,label:'Scanner',colors:['#273544','#eff6fb','#ff9b9b','#6bcf7f','#b19cd9']} :
  {value:1,label:en?'Vivid':'亮彩',colors:['#ffdf39','#ff9237','#42baff','#39f58f','#ffffff']},
];

/** Two direct choices, with selection confirmed by the receiver. */
export function PaletteChoices({value,onSelect,preview=false,scanner}:{
  value?:number;onSelect:(value:number)=>void;preview?:boolean;scanner:boolean;
}){
  const label=preview?(en?'Preview colors':'预览配色'):(en?'Display colors':'屏幕配色');
  return <div role="group" aria-label={label} className="grid min-w-0 grid-cols-2 gap-2">
    {paletteOptions(scanner).map(option=>{
      const active=option.value===value;
      return <button type="button" key={option.value} aria-pressed={active}
        data-palette={preview?undefined:option.value} data-preview-palette={preview?option.value:undefined}
        className={'inline-flex min-h-11 min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border px-1.5 py-1.5 text-sm font-semibold transition-colors '+
          (active?'bg-text text-ground border-text':'bg-panel text-muted border-line hover:bg-ground')}
        onClick={()=>{if(!active)onSelect(option.value);}}>
        <span className="flex items-center gap-[2px] rounded-full bg-[#101926] px-1.5 py-1 ring-1 ring-white/15" aria-hidden="true">
          {option.colors.map(color=><span key={color} className="size-2 rounded-full" style={{backgroundColor:color}}/>)}
        </span>
        <span>{option.label}</span>
      </button>;
    })}
  </div>;
}

function Preview({live,large,vivid,scanner,cafe}:{cafe:boolean;live:boolean;large:boolean;vivid:boolean;scanner:boolean}){
  return <svg aria-hidden="true" viewBox="0 0 132 48" className="w-[118px] max-w-full shrink-0 rounded-lg">
    <rect width="132" height="48" rx="6" fill="#0b111a"/>
    {live && cafe && <g>
      <rect x="59" y="10" width="14" height="16" rx="3" fill="#20272e" stroke="#445665"/>
      <text x="66" y="22" textAnchor="middle" fill="#fff" fontSize="11">S</text>
    </g>}
    {live ? <g transform="translate(4,4)">
      {Array.from({length:48},(_,i)=>{
        const right=i>=24, col=i%6, row=Math.floor(i%24/6);
        if(row<3 && col===(right?0:5) || large&&i===45)return null;
        const x=(right?66:0)+col*10,y=row*10;
        if(cafe && i===21)return <circle key={i} cx={x+4} cy={y+4} r="2.4" fill="#eee"/>;
        if(i===44)return <circle key={i} cx={x+4} cy={y+4} r="4" fill="#c5d1dd"/>;
        return <rect key={i} x={x} y={y} width="8" height="8" rx="1.8"
          fill={cafe?(i===7?'#55d3ff':row===3?'#2b3946':'#232529'):scanner?([2,7,32].includes(i)?'#ff9b9b':'#212b38'):[2,7,32].includes(i)?(vivid?'#ffdf39':'#ffc633'):vivid?
            (row===3?(i===22||i===43?'#138761':'#cd702c'):'#1457b8'):'#253446'}/>;
      })}
    </g>:<g>{Array.from({length:20},(_,i)=><rect key={i} x={7+i*6} y="8" width="4.5"
      height={i>12?14:32} rx="1" fill={i<9?(scanner?'#a6b8cf':vivid?'#42baff':'#c2526a'):(scanner?'#20252b':vivid?'#102953':'#242424')}/>)}
      <text x="85" y="37" fill={scanner?"#ff9b9b":"#e0e0e0"} fontSize="12" fontWeight="600">BASE</text></g>}
  </svg>;
}

type Props={
  release?:number; flags?:number; details:boolean; demo:boolean; info:string; error:string;
  palette?:number;changePalette:(value:number)=>void;paletteError:string;retryPalette:()=>void;
  change:(value:number)=>void; retry:()=>void;
};
export function ProspectorView({release,flags,details,demo,info,error,change,retry,palette,changePalette,paletteError,retryPalette}:Props){
  const live=!!((flags??0)&1),large=!!((flags??0)&2);
  const label=en?'Live keyboard layout':'实时键盘布局';
  return <section data-prospector-view className="space-y-3 rounded-xl border border-line p-3.5 text-sm">
    {release!==undefined && release>=21 && <div className="space-y-2 border-b border-line pb-3">
      <h4 className="font-semibold">{en?'Display colors':'屏幕配色'}</h4>
      {palette!==undefined ? <PaletteChoices scanner={release>=22} value={palette} onSelect={changePalette}/> :
       paletteError ? <p role="alert" className="text-red-500">{paletteError} <button className="underline" type="button" onClick={retryPalette}>{en?'Read again':'重新读取'}</button></p> :
       <p role="status" className="text-sm text-muted">{en?'Reading colors…':'正在读取配色…'}</p>}
    </div>}
    {release!==undefined && release<15 ? <p className="text-muted">{en?'Update this receiver to R30 to use the live layout by default.':'更新到 R30 后，接收器默认显示实时键盘布局。'}</p>:
    flags===undefined ? (!error&&<p role="status">{en?'Reading display settings…':'正在读取屏幕设置…'}</p>) : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="hidden sm:block"><Preview cafe={(release??0)>=29} scanner={palette===1 && (release??0)>=22} live={live} large={large} vivid={palette===1}/></div>
          <div><h4 className="font-semibold">{label}</h4>
            <p className="mt-1 text-xs leading-relaxed text-muted">{live&&(release??0)>=30?(en?'Colored splashes and a centered preview. Each active profile has its own color.':'多彩泼墨与中央弹字。右下角的五个槽位各有一种高亮色。'):live&&(release??0)>=29?(en?'Layer colors and a centered key preview':'按层高亮，中央短暂显示键名'):live?(en?'Active layer with key highlights':'显示当前层，按下按键时高亮'):(en?'WPM bar graph':'当前显示打字速度柱状图')}</p></div>
        </div>
        <button type="button" data-view="live" role="switch" aria-label={label} aria-checked={live}
          className="inline-flex min-h-11 items-center justify-center disabled:opacity-50"
          onClick={()=>change(flags^1)}>
          <span aria-hidden="true" className={'flex h-6 w-11 items-center rounded-full p-0.5 '+(live?'justify-end bg-teal-600':'justify-start bg-neutral-500')}>
            <span className="size-5 rounded-full bg-white shadow-sm"/>
          </span>
        </button>
      </div>
      {live&&<label className="flex items-center gap-2 border-t border-line pt-3">
        <input type="checkbox" data-view="large" className="size-4 shrink-0 accent-teal-600"
          checked={large} onChange={()=>change(flags^2)}/>
        {en?'19 mm trackball · hide the key to its right':'19 mm 轨迹球 · 隐藏紧邻右侧的键'}
      </label>}
      {details&&<p>{en?'Choose Keyboard status as the default page to see this view.':'将「默认页面」设为「键盘状态」后即可看到此布局。'}</p>}
      <p className="text-xs leading-relaxed text-muted" role="status">{info || (demo?
        (en?'This preview only affects the demo.':'只在本次演示中生效。'):
        (en?'Saved immediately to this receiver only.':'切换后立即保存到当前接收器。'))}</p>
    </>}
    {error&&<p className="text-red-500" role="alert">{error} <button type="button" className="underline" onClick={retry}>{en?'Read again':'重新读取'}</button></p>}
  </section>;
}
