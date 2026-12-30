import {usbWaitMessage} from '../update/ota';
import {useEffect, useRef, useState} from 'react';
import {lang} from '../lib/i18n';
import type {KeyboardDefinition} from '../lib/definitions';
import type {Transport} from '../lib/keyboard';
import {UnlockMap} from './Header';
import {Dialog, DialogContent, DialogDescription, DialogTitle} from './ui/dialog';

const en = lang === 'en';
const titles = en
  ? {idle: '', selecting: 'Select your keyboard', opening: 'Connecting to LisM…', handshake: 'Checking Studio…', locked: 'Press the unlock keys now', checking: 'Checking lock…', reading: 'Reading your keymap…', closing: 'Disconnecting…', failed: 'Could not read the keymap'}
  : {idle: '', selecting: '请选择键盘', opening: '正在连接 LisM…', handshake: '正在确认配置服务…', locked: '现在请按组合键解锁', checking: '正在检查解锁状态…', reading: '已解锁，正在读取键位…', closing: '正在断开配置连接…', failed: '未能读取键位'};
export type StartPhase = keyof typeof titles;

export function StudioConnection({macNative, device, phase, transport, role, error, checked, onCheck, onClose}: {
  macNative?: boolean;
  device: KeyboardDefinition;
  phase: StartPhase;
  transport: Transport | 'mock' | null;
  role?: number;
  error: string;
  checked: boolean;
  onCheck: () => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [elapsed,setElapsed] = useState(0);
  const mobileUsb=transport==='usb' && !!window.LisMNative;
  const pendingUpdate = phase==='idle' && mobileUsb && !error ? usbWaitMessage() : '';
  const choosing = phase === 'selecting';
  const unlock = phase === 'locked', failed = phase === 'failed';
  const preparing = phase === 'opening' || phase === 'handshake';
  const reading = phase === 'reading';
  const busy = preparing || phase === 'checking' || reading || phase === 'closing';
  const name = role === 1 ? 'Home' : role === 2 ? 'Work' : role === 3 ? (en ? 'Standalone' : '独立右手') : 'LisM';
  const canClose = phase !== 'closing' && (!preparing || !!window.LisMNative || macNative);
  useEffect(() => {
    setElapsed(0);
    if (!busy) return;
    const start = Date.now();
    const timer = setInterval(()=>setElapsed(Math.max(0,Math.floor((Date.now()-start)/1000))),1000);
    return ()=>clearInterval(timer);
  }, [busy,phase]);
  useEffect(() => { if (phase==='idle' && (error || pendingUpdate)) panel.current?.scrollIntoView({block:'nearest'}); },[phase,error,pendingUpdate]);
  if(pendingUpdate)return <div ref={panel} role="status" className="rounded-lg border border-line bg-ground p-3 text-sm leading-relaxed">
    <p className="font-medium">{pendingUpdate}</p>
  </div>;
  if (phase==='idle' || choosing || transport==='mock') return error || choosing ?
    <div ref={panel} data-studio-phase={phase} role={error?'alert':'status'} className="space-y-1 break-words text-sm">
      <p className={error?'text-accent-text':'text-muted'}>{error || titles.selecting}</p>
      {error && transport==='usb' && !mobileUsb && <p className="text-help text-muted">{/Mac/.test(navigator.platform)
        ? (en?'For three LisM ports select the one ending in 6. Close other editors first.':'请关闭其他配置窗口。三个 LisM 串口中，改配置选末尾为 6 的那项。')
        : (en?'Select the Studio serial port.':'接收器可能有多个同名串口，请选择 Studio 配置串口。')}</p>}
      {error && transport==='ble' && !window.LisMNative && !document.querySelector('meta[name="lism-corebluetooth"]') && <p className="text-help text-muted">{en?'Check BLE output and the selected profile. If missing, try filtering by name and service.':'请确认 BLE 高亮、槽位对应这台电脑。找不到设备时，展开上方的蓝牙帮助。'}</p>}
    </div> : null;

  const step = mobileUsb && phase==='handshake' ? 1 : preparing ? 0 : unlock || phase === 'checking' ? 1 : 2;
  const steps = mobileUsb && !unlock && phase!=='checking'
    ? (en ? ['USB access','Verify','Read'] : ['USB 授权','确认接收器','读取配置'])
    : en ? ['Connect','Unlock','Read'] : ['连接设备','按键解锁','读取配置'];
  return <Dialog open onOpenChange={open=>{if(!open && canClose)onClose();}}>
    <DialogContent data-studio-phase={phase} onInteractOutside={e=>e.preventDefault()}
      className="flex max-h-[90dvh] max-w-[470px] flex-col gap-4 overflow-y-auto overscroll-contain p-5 text-sm">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted">
        <span>{name} · {transport==='ble'?'BLE':'USB'}</span>
        {busy && <span className="flex items-center gap-2 tabular-nums"><i aria-hidden className="size-3 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin"/>{elapsed} s</span>}
        {unlock && <span className="inline-flex items-center gap-1.5"><i aria-hidden className="size-2 rounded-full bg-emerald-500"/>{en?'Connected':'已连接'}</span>}
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-xs">
        {steps.map((label,i)=><div key={label} aria-current={i===step?'step':undefined}
          className={'space-y-1.5 '+(i===step?'font-semibold':'text-muted')}>
          <div className={'mb-1.5 h-1 rounded-full '+(i<step?'bg-emerald-500':i===step?'bg-text':'bg-line')}/>{label}
        </div>)}
      </div>
      <div className="space-y-1.5" aria-live="polite">
        <DialogTitle className="text-lg">{mobileUsb && phase==='opening' ? (en?'Connecting via USB…':'正在连接 USB 接收器…') : mobileUsb && reading ? (en?'Reading configuration…':'正在读取配置…') : titles[phase]}</DialogTitle>
        <DialogDescription>
          {macNative && preparing ? (en?'Allow LisM Studio to use Bluetooth if prompted. Keep BLE selected and wait for the unlock prompt.':'首次使用时，请允许 LisM Studio 访问蓝牙。请保持接收器上 BLE 高亮，等到显示解锁提示再按键。')
          : mobileUsb && phase==='handshake' ? (en?'USB access granted. Waiting for the receiver to identify its Studio service. Keep the cable connected.':'USB 已授权，正在等接收器回复设备信息和配置服务列表。请保持数据线连接。')
          : mobileUsb && preparing ? (en?'Allow USB access if prompted. R16 and newer receivers open without the keyboard shortcut.':'请在系统弹窗中允许 USB 访问。R16 及更新版本的接收器无需按组合键。')
          : mobileUsb && unlock ? (en?'This receiver is locked. Reconnect for USB access on R16 or later or use the shortcut on older firmware.':'当前接收器仍锁定。R16 及更新版本请重新连接，旧版请按下方组合键，更新到 R16 后可免按键。')
          : preparing ? (en?'Wait for the unlock prompt. No keys needed yet.':'请等到出现解锁提示再按键。')
          : unlock || phase==='checking' ? (en?'Start on Base. The editor opens automatically once unlocked.':'从 Base 层开始，解锁后会自动进入配置页。')
          : failed ? error : reading ? (en?'Keep the keyboard connected. Do not press the shortcut again.':'请保持连接，无需重复按组合键。')
          : (en?'Closing the Studio connection.':'正在关闭配置通道。')}
        </DialogDescription>
      </div>
      {(preparing || unlock || phase==='checking') && <>
        {!(mobileUsb && preparing) && device.layout && device.unlock && <div className={'rounded-lg border border-line bg-ground p-3 '+(preparing?'opacity-60':'')}>
          <UnlockMap keys={device.layout.filter(k=>k.position<(device.bodyKeyCount??42))} {...device.unlock}/>
        </div>}
        {!preparing && <ol className="space-y-2 leading-relaxed">
          <li><b>1 · {en?'Hold Delete':'按住 Delete'}</b>{en?' at the far left of the left bottom row until Device is active.':'，位于左手底排最左侧，等到进入 Device 层。'}</li>
          <li><b>2 · {en?'Tap Backspace':'轻点退格键'}</b>{en?' at the far left of the right bottom row, then release Delete.':'，位于右手底排最左侧，再松开 Delete。'}</li>
        </ol>}
        {checked && unlock && <p role="status" className="text-accent-text">{en?'Still locked. If remapped, use your Studio Unlock key.':'仍未解锁。如改过键位，请使用自己设置的 Studio 解锁键。'}</p>}
      </>}
      {busy && elapsed>=6 && <p role="status" className="text-help text-muted">{mobileUsb && preparing
        ? (en?'Keep the USB cable connected. Close other configuration tools.':'请保持数据线连接，关闭其他配置工具。R15 请先切到 USB 输出。')
        : preparing
        ? (en?'Still waiting. Check that the keyboard is on the correct profile and no other configurator is open.':'还在等待设备响应。请确认已切到当前设备的配置，并关闭其他配置工具。')
        : (en?'Still waiting for the device to respond.':'仍在等待设备响应。')}</p>}
      {canClose && <div className="flex flex-wrap gap-2">
        <button className="rounded-lg border border-line bg-panel px-3 py-2.5" onClick={onClose}>{preparing ? (en?'Cancel':'取消连接') : (en?'Disconnect':'断开配置连接')}</button>
        {(unlock || failed || phase==='checking') && <button className="flex-1 whitespace-nowrap rounded-lg bg-text px-3 py-2.5 font-medium text-ground disabled:opacity-60" onClick={onCheck} disabled={phase==='checking'}>
          {failed ? (en?'Retry read':'重新读取') : (en?'Check unlock':'检查解锁状态')}</button>}
      </div>}
    </DialogContent>
  </Dialog>;
}
