import {Response as StudioResponse} from '@zmkfirmware/zmk-studio-ts-client';
import {AndroidFrames,AndroidUsbReplies} from './android-frame.ts';
import {createStudioSession} from '@4mplelab/keebline-zmk/studio-session';

type Bridge = {postMessage(message: string): void; setPreviewOpen?(visible:boolean):void};
type NativeReply = {id?: number; ok?: boolean; value?: unknown; error?: string; event?: 'data' | 'closed' | 'resumed'; session?: number; data?: string};
declare global {
  interface Window {
    LisMNative?: Bridge;
    lismNativeReply?: (reply: NativeReply) => void;
  }
}

/** Android owns permissions, device selection, USB Host and GATT; Studio framing stays in keebline. */
export const isAndroidApp = () => typeof window !== 'undefined' && !!window.LisMNative;
let nextId = 0;
const links=new WeakMap<object,{session:number;usb:boolean}>();
// Only one native picker/connection may exist. Cancellation is scoped to its request id.
let connectingId:number | undefined;
let cancelUsbOpening:(()=>void)|undefined;
export async function duringUsbOpen<T>(cancel:()=>void,open:()=>Promise<T>):Promise<T>{
  cancelUsbOpening=cancel;
  try { return await open(); }
  finally { if(cancelUsbOpening===cancel)cancelUsbOpening=undefined; }
}
export function cancelAndroidConnect(){
  cancelUsbOpening?.();
  if(connectingId!==undefined)void request('cancel',{requestId:connectingId}).catch(()=>{});
}
const pending = new Map<number, {resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>}>();
const listeners = new Set<(reply: NativeReply) => void>();
let installed = false;

function install() {
  if (installed) return;
  installed = true;
  window.lismNativeReply = reply => {
    if (reply.event) { for (const listener of [...listeners]) listener(reply); return; }
    const entry = reply.id === undefined ? undefined : pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id!); clearTimeout(entry.timer);
    if (reply.ok) entry.resolve(reply.value);
    else entry.reject(Error(reply.error || '安卓配置操作失败'));
  };
}

function request<T>(method: string, args: object = {}, timeoutMs = 15000): Promise<T> {
  if (!isAndroidApp()) return Promise.reject(Error('当前不是 LisM 安卓应用'));
  install();
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    if(method==='connect'||method==='connectUsb')connectingId=id;
    const timer = setTimeout(() => {
      pending.delete(id);
      window.LisMNative?.postMessage(JSON.stringify({id: ++nextId, method: 'cancel', args: {requestId: id}}));
      reject(Error(method === 'export' ? '保存操作超时；文件可能已写入，请检查所选位置' : '操作超时，请重新连接'));
    }, timeoutMs);
    pending.set(id, {resolve: value => resolve(value as T), reject, timer});
    try { window.LisMNative!.postMessage(JSON.stringify({id, method, args})); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}

function decode(data: string): Uint8Array {
  const value = atob(data); return Uint8Array.from(value, c => c.charCodeAt(0));
}
function encode(data: Uint8Array): string {
  let result = ''; for (const value of data) result += String.fromCharCode(value);
  return btoa(result);
}

export type AndroidTarget = {kind: 'android-ble'; address: string; name: string} | {kind:'android-usb';name:string};
export async function selectAndroidTarget(kind:'usb'|'ble'='ble'): Promise<AndroidTarget> {
  if(kind==='usb')return {kind:'android-usb',name:'LisM'};
  const selected = await request<{address: string; name: string}>('select', {}, 120000);
  return {kind: 'android-ble', ...selected};
}

export async function openAndroidSession(target: AndroidTarget, diagnostics?: (event: {phase: string; message: string}) => void) {
  const abortController = new AbortController();
  const usb=target.kind==='android-usb';
  type Link={session:number;name:string};
  const connection=await (usb ? request<Link>('connectUsb',{},90000)
    : request<Link>('connect',{address:target.address},45000)).finally(()=>{connectingId=undefined;});
  let closed = false;
  let resume: (() => void) | undefined;
  let closing: Promise<void> | undefined;
  let lockTimer:ReturnType<typeof setTimeout>|undefined;
  const frames=new AndroidFrames();
  const usbReplies=usb ? new AndroidUsbReplies() : null;
  const validReply=(payload:Uint8Array)=>{
    const reply=StudioResponse.decode(payload);
    return !!reply.requestResponse !== !!reply.notification;
  };
  let stage='设备信息', received=0, written=0, opening=usb;
  let stageReceived=0, stageWritten=0;
  let terminalError:unknown;
  const started=Date.now();
  const note=(message:string)=>diagnostics?.({phase:'usb',message});
  const cancel=()=>{void finish(Error('已取消 USB 连接'));};
  let input: ReadableStreamDefaultController<Uint8Array>;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) { input = controller; },
    cancel(reason) { return finish(reason); },
  });
  const finish = (error?: unknown, disconnect = true): Promise<void> => {
    if (closed) return closing ?? Promise.resolve();
    closed = true;
    if(error){
      terminalError=error;
      if(usb&&!opening)diagnostics?.({phase:'usb-end',message:error instanceof Error?error.message:'USB 会话已结束'});
    }
    clearTimeout(lockTimer);
    listeners.delete(receive);
    try { if (error) input.error(error); else input.close(); } catch { /* stream already ended */ }
    closing = disconnect ? request('disconnect', {session: connection.session}).then(() => {}, () => {}) : Promise.resolve();
    if (!abortController.signal.aborted) abortController.abort(error);
    return closing;
  };
  const receive = (reply: NativeReply) => {
    if (closed || reply.session !== connection.session) return;
    if (reply.event === 'resumed') resume?.();
    if (reply.event === 'data' && reply.data) {
      try {
        const chunk=decode(reply.data);
        if(opening && chunk.length){
          received+=chunk.length;
          if(received-stageReceived===chunk.length)note('收到'+stage+'首包，用时 '+(Date.now()-started)+' ms');
        }
        if(usbReplies){
          for(const frame of usbReplies.push(chunk,validReply))input.enqueue(frame);
        }else input.enqueue(chunk);
      }
      catch (error) { void finish(error); }
    }
    if (reply.event === 'closed') {
      void finish(Error(reply.error || (usb?'USB 已断开':'蓝牙连接已断开')), false);
    }
  };
  listeners.add(receive);
  const close = () => finish();
  const writable = new WritableStream<Uint8Array>({async write(bytes) {
    if (closed) throw Error(usb?'USB 连接已关闭':'蓝牙连接已关闭');
    try {
      for(const frame of frames.push(bytes)){
        await request('write', {session: connection.session, data: encode(frame)}, 20000);
        if(opening){written++;note('USB 已发送 '+written+' 帧，用时 '+(Date.now()-started)+' ms');}
      }
    }
    catch (error) { await finish(error); throw error; }
  }, abort(reason) { return finish(reason); }});
  try {
    diagnostics?.({phase: 'transport', message: usb?'USB 配置串口已连接':'安卓蓝牙通道已连接'});
    const open=()=>createStudioSession({label: connection.name || target.name, readable, writable, close, abortController,
      androidUsbHandshake:usb,
      resetUsbReply:usbReplies ? ()=>usbReplies.reset():undefined,
      diagnostics:usb ? event=>{
        if(!opening){
          if(event.action==='usb-unresponsive')diagnostics?.({phase:'usb-end',message:event.message});
          return;
        }
        if(event.action==='rpc-start' && event.attempt===1){
          stage=event.request==='custom.listCustomSubsystems'?'配置服务列表':'设备信息';
          stageReceived=received;stageWritten=written;
        }
        diagnostics?.(event);
      }:undefined});
    const session = usb ? await duringUsbOpen(cancel,open) : await open();
    opening=false;
    // The link can survive an app switch while Studio's lock changes. Verify the
    // same link once, without BEGIN (relocks) or reloading a live editor's work.
    const locks = new Set<(unlocked: boolean) => void>();
    let unlocked: boolean | undefined;
    let verifying = false;
    let lockVersion = 0;
    // A missed indication should not strand the unlock dialog. Poll only while
    // awaiting the first unlock, with a bounded number of foreground reads.
    let firstUnlock=true, attempts=0;
    const watchLock = (state:boolean) => {
      clearTimeout(lockTimer);
      if(state){firstUnlock=false;return;}
      if(!firstUnlock || closed || attempts>=12)return;
      lockTimer=setTimeout(()=>{
        if(closed || !firstUnlock || document.hidden)return;
        attempts++;
        resume?.();
      },attempts<5?1800:4000);
    };
    const publish = (next: boolean) => {
      watchLock(next);
      lockVersion++;
      if (unlocked === next) return;
      unlocked = next;
      for (const listener of locks) listener(next);
    };
    session.onLock(publish);
    resume = async () => {
      if (closed || verifying || !locks.size) return;
      verifying = true;
      const version = lockVersion;
      try {
        const state = (await session.rpc({core: {getLockState: true}})).core?.getLockState;
        if (state !== 0 && state !== 1) throw Error('无法确认配置锁状态');
        if (!closed && lockVersion === version) publish(state === 1);
      } catch (error) {
        if (!closed) await finish(error);
      } finally { verifying = false; }
    };
    const connected={...session,
      onLock(listener: (unlocked: boolean) => void) {
        locks.add(listener);
        return () => { locks.delete(listener); };
      },
      async rpc(req: unknown) {
        const version = lockVersion;
        const result = await session.rpc(req);
        const state = result.core?.getLockState;
        if ((state === 0 || state === 1) && version === lockVersion) {
          lockVersion++;
          unlocked = state === 1;
          watchLock(unlocked);
        }
        return result;
      },
    };
    links.set(connected,{session:connection.session,usb});
    return connected;
  } catch (error) {
    await close();
    if(usb && terminalError)throw terminalError;
    if(usb && opening && error instanceof Error && error.message==='通信超时'){
      const bytes=received-stageReceived, count=written-stageWritten;
      const why=!count?'手机未确认 USB 写入，请拔插接收器后重试。'
        :bytes?'收到数据但没有匹配的回复，请关闭其他配置工具后重试。'
        :'接收器没有返回数据。若仍在用 R24 或更早固件，请用蓝牙 OTA 或电脑 UF2 更新接收器至 R25。';
      throw Error('USB 已授权，读取'+stage+'超时（已发 '+count+' 帧，收到 '+bytes+' 字节）。'+why);
    }
    throw error;
  }
}

/** Save through Android's document picker; the caller observes cancellation/failure. */
export async function downloadFile(name: string, blob: Blob): Promise<void> {
  if (isAndroidApp()) {
    if (blob.size > 8 * 1024 * 1024) throw Error('导出文件超过 8 MB');
    await request('export', {name, mime: blob.type || 'application/octet-stream', data: encode(new Uint8Array(await blob.arrayBuffer()))}, 180000);
    return;
  }
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Scope foreground mode to the very link that authorized this update. */
export async function androidTransfer(active:boolean,session:object,usb:boolean){
  if(!isAndroidApp())return;
  const link=links.get(session);
  if(!link || link.usb!==usb)throw Error('连接方式已变化，请重新连接后更新');
  await request('transferMode',{active,...link},6000);
}
