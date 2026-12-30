import {exchange,previewExchange} from '../lib/lism-exchange';
import {LisMModel} from '../lib/lism-model';
import {DevicePreferences} from './DeviceOptions';
import {useEffect, useRef, useState} from 'react';
import type {LisMController} from '../lib/lism-session';
import {LisMOta} from './LisMOta';
import {downloadFile} from '../lib/android-transport';
import {LisMPointerSettings, type LisMPointerSettingsProps} from './LisMPointerSettings';
import {useAsk} from './Dialog';
import {LisMAdvanced,type AdvancedProps} from './LisMAdvanced';
import {Card, Page} from './SettingsPages';

const roleName = (control:LisMController) => control.demo ? 'Home 演示' :
  ['','Home 接收器','Work 接收器','右手独立模式'][control.state.role];

import {planExtras,readExtras} from '../lib/full-backup';
import {viewBackup,type ViewBackup} from '../lib/view-backup';
type ConfigProps = LisMPointerSettingsProps & {
  control:LisMController; viewer?:ViewBackup; restoreView?:(v:ViewBackup)=>void; backup?:boolean; pending?:boolean; blocked?:boolean;
};

export function LisMConfig({control,viewer,restoreView,onChanged,locked,refresh,onBusyChange,backup,pending,blocked}:ConfigProps) {
  const ask=useAsk();
  const guard=useRef({control,refresh,locked,pending,live:true});
  guard.current={control,refresh,locked,pending,live:true};
  useEffect(()=>{guard.current.live=true;return ()=>{guard.current.live=false;};},[]);
  const current=()=>guard.current.live && guard.current.control===control && guard.current.refresh===refresh && !guard.current.locked && !guard.current.pending;
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  useEffect(()=>{if(backup && busy){onBusyChange?.(true);return ()=>onBusyChange?.(false);}},[backup,busy,onBusyChange]);
  const run=async(job:()=>Promise<void>)=>{
    if (busy || locked || blocked) return;
    setBusy(true); setMessage('');
    try{await job();}catch(e){setMessage((e as Error).message);}
    finally{setBusy(false);}
  };
  const role=roleName(control);
  const confirm=async (source:string,records:string[]=[]) => ask.confirm({
    title:source + ' · ' + role, ok:'应用配置', warning:true,
    body:'将替换当前键位、组合键、时间参数、模块开关和轨迹球设置。应用后可在顶部保存或放弃。蓝牙配对不会改变。'+(records.length?'以下设置会立即单独保存，无法通过顶部放弃撤销。'+records.join('、'):'独立设置保持原值。'),
  });
  const [includeView,withView]=useState(false);
  const disabled=busy || locked || blocked;
  if(!backup) return <section className="space-y-4 rounded-xl border border-line bg-panel p-5">
    <h2 className="font-semibold">LisM 模块 · {role}</h2>
    <DevicePreferences control={control} locked={locked} refresh={refresh} scroll onBusyChange={onBusyChange}/>
    <LisMPointerSettings control={control} locked={locked} refresh={refresh} onChanged={onChanged} onBusyChange={onBusyChange}/>
  </section>;
  return <section className="space-y-4 rounded-xl border border-line bg-panel p-5">
    <h2 className="font-semibold">LisM 完整配置 · {role}</h2>
    <p className="text-sm leading-relaxed">包含 8 层键位、组合键、宏、多次轻点、时间参数、模块、轨迹球、连接偏好、电源、灯光、Game 续按、屏幕和主机规则。只导出已应用的配置，不含蓝牙密钥。</p>
    {viewer&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={includeView} disabled={disabled} onChange={e=>withView(e.target.checked)}/>同时导出或恢复本机外观、图例配色与球体尺寸</label>}
    <p className="text-sm text-muted">{control.demo ? '演示文件只能在演示中导入。每次重新进入演示都会恢复初始值。' : '仅可导入同角色的真机备份。Home、Work 和独立右手分别保存。'}</p>
    {locked && <p className="text-sm">请先在键盘上解锁 Studio。</p>}
    {pending && <p className="text-sm">请先保存或放弃当前更改，再导入或载入默认配置。</p>}
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <button disabled={disabled} className="rounded border border-line px-3 py-2 disabled:opacity-50" onClick={()=>void run(async()=>{
        const data=await control.export();
        const extra=await readExtras(control);
        await downloadFile('LisM-'+role+'-完整配置.json',new Blob([JSON.stringify({...data,...extra,...(includeView?{viewer}: {})},null,2)],{type:'application/json'}));
        setMessage('已导出完整配置。');
      })}>导出完整配置</button>
      <label className={'relative rounded border border-line px-3 py-2 '+(disabled || pending ? 'opacity-50':'cursor-pointer')}>导入同角色完整配置
        <input disabled={disabled || pending} className="absolute inset-0 w-full cursor-pointer opacity-0" type="file" accept=".json,application/json" onChange={e=>{
          const file=e.target.files?.[0]; e.target.value=''; if(!file)return;
          void run(async()=>{
            if(file.size>150000)throw Error('备份文件过大');
            const expected=control.state;
            const data=JSON.parse(await file.text());
            if(data?.format!==(control.demo?'linus-lism-demo':'linus-lism') || data.role!==control.state.role)
              throw Error('备份类型或角色不匹配，演示与真机不能混用。');
            const view=includeView&&data.viewer!==undefined?viewBackup(data.viewer):undefined;
            if(includeView && data.viewer!==undefined && !view)throw Error('备份中的外观信息不完整。可取消勾选后仅导入设备配置。');
            const extra=await planExtras(control,data,current);
            if(!current() || !await confirm(view?'导入配置并立即恢复本机外观':'导入完整配置',extra.names))return;
            await control.import(data,expected,current);
            try{await extra.apply();}catch(e){await onChanged();throw e;}
            if(view&&current())restoreView?.(view);
            await onChanged();setMessage('已应用备份，请核对后在顶部保存或放弃。'+(extra.names.length?'已单独保存 '+extra.names.join('、')+'。':'')+(view?'本机外观已单独恢复。':''));
          });
        }}/>
      </label>
      <button disabled={disabled || pending} className="rounded border border-line px-3 py-2 disabled:opacity-50" onClick={()=>void run(async()=>{
        const expected=control.state;
        if(!await confirm('载入默认配置'))return;
        await control.loadDefaults(expected,current);await onChanged();setMessage('已载入默认配置，尚未执行保存。');
      })}>载入默认配置</button>
    </div>
    <details className="border-t border-line pt-4 text-sm">
      <summary className="cursor-pointer font-semibold">交换 42 键布局 · KeyboardHub</summary>
      <p className="my-3 leading-relaxed text-muted">仅交换八层本体键位。导入会保留原切层入口、解锁位置、专用动作和不支持的键。模块位置、组合键、宏、配对及其他设置不变。完整迁移请用上方备份。</p>
      <div className="flex flex-wrap gap-3">
        <button disabled={disabled||pending} className="rounded border border-line px-3 py-2 disabled:opacity-50" onClick={()=>void run(async()=>{
          const data=await control.export();if(!current())return;
          const doc=exchange(new LisMModel(Uint8Array.from(data.model)));
          await downloadFile('LisM-42.keymap.json',new Blob([JSON.stringify(doc,null,2)],{type:'application/json'}));
          setMessage('已导出 8 层、每层 42 键。');
        })}>导出键位</button>
        <label className={'relative rounded border border-line px-3 py-2 '+(disabled||pending?'opacity-50':'cursor-pointer')}>预览导入键位
          <input type="file" accept=".json,application/json" disabled={disabled||pending} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(!file)return;
            void run(async()=>{
              if(file.size>300000)throw Error('键位文件过大');
              const doc=JSON.parse(await file.text());if(!current())return;
              const data=await control.export();if(!current())return;
              const {next,count,skipped,byLayer}=previewExchange(new LisMModel(Uint8Array.from(data.model)),doc);
              const stats='保留 '+skipped+' 个专用、受保护或不支持的位置。';
              if(!count){setMessage('没有可应用的键位差异。'+stats);return;}
              const changes=byLayer.map((n,i)=>n?'层 '+i+' 改 '+n+' 键':'').filter(Boolean).join('、');
              if(!await ask.confirm({title:role+' · 应用 '+count+' 处键位改动',body:changes+'。'+stats+'应用后请在键位页核对，再保存或放弃。',ok:'应用到草稿',warning:true})||!current())return;
              await control.import({...data,model:Array.from(next.bytes)},data.state,current);
              await onChanged();setMessage('已应用 '+count+' 个键位，请核对后在顶部保存或放弃。');
            });
          }}/>
        </label>
      </div>
    </details>
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}

export function LisMStatus({control,locked,transport,page,onBackup,pending,...props}: AdvancedProps & {
  control:LisMController;locked:boolean;transport:string|null;page:'connection'|'device'|'led';onBackup:()=>void;pending:boolean;
}){
  const [state,setState]=useState(control.state),[error,setError]=useState(''),[tick,refresh]=useState(0);
  useEffect(()=>{
    let live=true;
    if(!locked && page==='device')control.inspect().then(s=>{if(live){setState(s);setError('');}},e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[control,locked,page,tick]);
  const role=roleName(control);
  const link=control.demo?'离线演示':transport==='usb'?'USB':transport==='ble'?'蓝牙 BLE':'未连接';
  if(page!=='device')return <Page title={page==='led'?'LED':'连接'}>
    <Card title={page==='led'?'左右手指示灯':role} aside={link}>
      <LisMAdvanced {...props} key={page} page={page} control={control} locked={locked} pending={pending}/>
    </Card>
    {page==='connection'&&<DevicePreferences control={control} locked={locked} refresh={props.refresh} onBusyChange={props.onBusyChange}/>}
  </Page>;
  const label=locked?'等待解锁':error?'状态读取失败':state.flags&8?'上次保存失败，请重新读取':state.flags&4?'正在保存':!(state.flags&1)?'配置尚未就绪':state.flags&2?'已应用，待保存':pending?'有待提交的更改':'已保存';
  return <Page title="设备">
    <Card title={role} aside={link}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-sm">
        <dt>配置状态</dt><dd>{label}</dd>
        {!locked && !error && <><dt>当前修订号</dt><dd>{state.revision}</dd><dt>保存修订号</dt><dd>{state.persisted}</dd></>}
        <dt>键位布局</dt><dd>8 层 · 42 个本体位置 + 16 个模块位置</dd>
      </dl>
      {!control.demo && !locked && !error && !(state.flags&1) && state.revision===0 && <p role="alert" className="text-sm">
        若刷新后修订号一直为 0，请用 USB 连接当前主控，双击 Reset 进入 UF2 磁盘，将对应角色的 R27 固件拷入。不要刷入清除设置的固件。
      </p>}
      {control.demo && <p className="text-sm text-muted">这里显示本次演示状态，不会读取或写入真机。</p>}
      {error && <p role="alert" className="text-sm">{error}</p>}
      <div className="flex gap-4 text-sm"><button disabled={locked} className="underline disabled:opacity-50" onClick={()=>refresh(x=>x+1)}>刷新状态</button><button className="underline" onClick={onBackup}>备份与恢复</button></div>
    </Card>
    {!control.demo && window.LisMNative && transport==='usb' &&
      <p className="text-sm text-muted">{control.wiredConfig?'USB 配置已授权。':'USB 配置已连接。'}改键无需额外解锁，安装固件前需要实体按键确认。</p>}
    {!control.demo && !!(state.flags&1) && <LisMOta usb={!!window.LisMNative && transport==='usb'} key={state.boot} control={control} disabled={locked||pending||!!error||!!(state.flags&14)} onBusyChange={props.onBusyChange}/>}
    {!control.demo && !!(state.flags&1) && !window.LisMNative && <Card title="固件更新">
      <p className="text-sm text-muted">请先备份并保存配置，断开配置连接后，在首页选择「通过 USB 更新固件」。</p>
      {pending || error || (state.flags & 14) ? <p className="text-sm">请先处理未保存的配置。</p> :
        <a className="w-fit text-sm underline" href={import.meta.env.BASE_URL+'update/index.html'} target="_blank" rel="noopener noreferrer">打开固件更新页 ↗</a>}
    </Card>}
    <Card title="电源与显示"><LisMAdvanced {...props} page="device" control={control} locked={locked}/></Card>
  </Page>;
}
