import {useEffect, useState} from 'react';
import {canReconnect, type Discovery} from '@4mplelab/keebline-zmk/browser';
import {lang} from '../lib/i18n';

const en=lang==='en';
const action='rounded-md border border-line bg-panel px-3 py-1.5 font-medium text-text hover:bg-ground';
export function BrowserConnectionHelp({connect, ble}: {connect:(which:Discovery)=>void; ble:boolean}) {
  const mac=/Mac/.test(navigator.platform);
  const native=!!document.querySelector('meta[name="lism-corebluetooth"]');
  const [expanded,setExpanded]=useState(false);
  const [known,setKnown]=useState<BluetoothDevice[]>([]);
  useEffect(()=>{
    if(!expanded || !ble || !navigator.bluetooth?.getDevices)return;
    // Only this origin's pre-authorized devices. No active scan or auto-connect.
    let stopped=false;
    void navigator.bluetooth.getDevices().then(list=>{
      if(!stopped)setKnown(list.filter(device=>canReconnect(device) && /^lism/i.test(device.name??'')));
    }).catch(()=>{ /* The regular user-initiated chooser is still available. */ });
    return ()=>{stopped=true;};
  },[expanded,ble]);
  return <div className="space-y-1.5 text-help leading-relaxed text-muted">
    {native && <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-line bg-ground p-3">
      <button type="button" className={action} onClick={()=>connect('mac')}>{en?'Connect via Mac Bluetooth':'Mac 蓝牙直连'}</button>
      <span>{en?'Already typing on this Mac? Use the existing LisM connection. Allow LisM Studio to access Bluetooth when prompted.':
        '适用于已连接这台 Mac 的 LisM。首次使用请允许 LisM Studio 访问蓝牙。'}</span>
    </div>}
    {ble && <p><strong className="text-text">BLE</strong>　{en?
      'Select this computer’s Bluetooth profile and BLE output. Wait for the unlock prompt after connecting.':
      '选择这台电脑对应的蓝牙槽位，确认接收器上 BLE 高亮。连接后按网页提示解锁。'}</p>}
    {mac && <p><strong className="text-text">USB</strong>　{en?
      'For a Home or Work receiver with three LisM ports, choose the one ending in 6 (e.g. cu.usbmodem3106).':
      'Home 或 Work 出现三个同名串口时，改配置选末尾为 6 的那项，例如 cu.usbmodem3106。'}</p>}
    {ble && <details onToggle={event=>setExpanded(event.currentTarget.open)}>
      <summary className="w-fit cursor-pointer py-1 font-medium text-text">{en?'Can’t find LisM over BLE?':'蓝牙列表里找不到 LisM？'}</summary>
      <div className="mt-1 space-y-2 rounded-md border border-line bg-ground p-3">
        {known.length>0 && <>
          <p>{en?'Already allowed on this site':'本站已获授权的设备'}</p>
          <div className="flex flex-wrap gap-2">{known.map(device=>
            <button key={device.id} type="button" className={action} onClick={()=>connect({device})}>
              {en?'Connect':'连接'} {device.name}</button>)}</div>
        </>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} onClick={()=>connect('name')}>{en?'Filter by name and service':'按名称和服务查找 LisM'}</button>
          <button type="button" className={action} onClick={()=>connect('all')}>{en?'Show all BLE devices':'显示全部 BLE 设备'}</button>
        </div>
        <p>{en?'Only select your own keyboard or receiver. If renamed, use Show all.':
          '只选择自己的键盘或接收器。改过蓝牙名称时，可用“显示全部 BLE 设备”。'}</p>
        {native ? <p>{en?'If Chrome cannot use a device, close the picker and choose Connect via Mac Bluetooth.':
          'Chrome 找不到接收器或提示不支持时，请关闭选择框，点击上方“Mac 蓝牙直连”。'}</p> : mac && <p>{en?'If the list is empty, allow your browser in System Settings → Privacy & Security → Bluetooth. Keep the chooser open while switching back to the Mac profile. Keep your pairing.':
          '列表仍为空时，在系统设置 → 隐私与安全性 → 蓝牙中确认浏览器有权限。保持选择框打开，将接收器从其他槽位切回 Mac 槽位。保留现有配对。'}</p>}
      </div>
    </details>}
  </div>;
}
