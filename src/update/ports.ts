import {checkDevice,checkTarget,parseInfo,verifyImage,type Device,type Release} from './release.ts';
import {serialDfu,type DfuLine,type DfuProgress,type FirmwareImage} from './serial-dfu.ts';

export const APP_FILTERS=[{usbVendorId:0x1d50,usbProductId:0x615e}];
export const BOOT_FILTERS=[
  {usbVendorId:0x2886,usbProductId:0x0044}, // XIAO nRF52840
  {usbVendorId:0x2886,usbProductId:0x0045}, // XIAO nRF52840 Sense
  {usbVendorId:0x16c0,usbProductId:0x27dd}, // LisM bootloader
];
export const matches=(port:SerialPort, filters:typeof APP_FILTERS)=>{
  const info=port.getInfo();
  return filters.some(x=>info.usbProductId===x.usbProductId && info.usbVendorId===x.usbVendorId);
};
export const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function deadline<T>(p:Promise<T>,timeout:number,why:string):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([p,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(why)),timeout);})]);}
  finally{clearTimeout(timer);}
}

// Web Serial open() cannot be aborted. Quarantine the handle until a late
// open has closed, so the earlier attempt cannot take over a user's retry.
const opening=new WeakSet<SerialPort>();
export async function openForUpdate(port:SerialPort,timeout=6500){
  if(opening.has(port))throw Error('上次串口请求仍未结束。请拔插后重试。');
  opening.add(port);
  const request=Promise.resolve().then(()=>port.open({baudRate:115200,bufferSize:4096}));
  try{await deadline(request,timeout,'打开 USB 串口超时。请检查数据线或关闭占用该端口的程序。');}
  catch(e){
    // The caller never acquires a reader/writer on this path.
    void request.then(()=>port.close(),()=>{}).catch(()=>{}).finally(()=>opening.delete(port));
    throw e;
  }
  opening.delete(port);
}
async function withLine<T>(port:SerialPort, run:(line:DfuLine)=>Promise<T>):Promise<T>{
  await openForUpdate(port);
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined,writer:WritableStreamDefaultWriter<Uint8Array>|undefined;
  let reading:Promise<ReadableStreamReadResult<Uint8Array>>|undefined;
  try{
    if(!port.readable || !port.writable) throw Error('系统未提供可用的 USB 串口');
    await deadline(port.setSignals({dataTerminalReady:true}),2200,'设置串口超时');
    reader=port.readable.getReader();writer=port.writable.getWriter();
    await sleep(150);
    return await run({
      async write(bytes){
        await deadline(writer!.write(bytes.slice()),4500,'串口写入超时');
      },
      async read(timeout){
        reading??=reader!.read();
        let timer:ReturnType<typeof setTimeout>|undefined;
        try {
          const result=await Promise.race([reading,new Promise<null>(r=>{timer=setTimeout(()=>r(null),timeout);})]);
          if(!result)return null;
          reading=undefined;
          if(result.done)throw Error('USB 串口已断开');
          return result.value;
        }finally{clearTimeout(timer);}
      },
    });
  }finally{
    if(reader) {
      await deadline(reader.cancel(),850,'').catch(()=>{});
      try{reader.releaseLock();}catch{/* device reset */}
    }
    if(writer) {try{writer.releaseLock();}catch{/* device reset */}}
    await deadline(port.close(),1400,'').catch(()=>{});
  }
}
const timeoutInfo='未收到更新端口回复。请选同名设备的另一个串口。R8 及更早的设备需要先手动安装一次。';
async function ask(line:DfuLine,cmd:string){
  await line.write(new TextEncoder().encode(cmd+'\n'));
  let reply='';const end=Date.now()+2400;
  while(Date.now()<end){
    const data=await line.read(Math.max(1,end-Date.now()));if(!data)break;
    reply+=new TextDecoder().decode(data);
    if(reply.length>1024)break;
    const complete=reply.split('\n');reply=complete.pop()!;
    for(const part of complete)if(part.startsWith('zfu1 '))return part.trim();
  }
  throw Error(timeoutInfo);
}
export function inspectDevice(port:SerialPort):Promise<Device>{
  if(!matches(port,APP_FILTERS))throw Error('请选择正常运行的 LisM 更新串口');
  return withLine(port,async line=>parseInfo(await ask(line,'zfu1 info')));
}
export const stateText={
  locked:'先按住右下角 Device／Esc，再点右手第四排最左键 Backspace／Mark，松开全部按键后重试。',
  busy:'设备正在工作，请松开全部按键并等候配置完成。',
  dirty:'有修改尚未保存。请先回到配置页面保存或放弃修改，再更新。',
  ready:'设备就绪',
};
export function chooseBoot(before:SerialPort[],now:SerialPort[],picked?:SerialPort){
  const boots=now.filter(p=>matches(p,BOOT_FILTERS));
  if(before.some(p=>matches(p,BOOT_FILTERS)) || boots.length>1)
    throw Error('检测到其他刷写端口。请只接一块要更新的板子后重新开始。');
  if(picked && (!matches(picked,BOOT_FILTERS)||before.includes(picked)||!boots.includes(picked)))
    throw Error('请选择这次重启后新出现的 Bootloader 串口');
  return boots[0];
}

type Clock=()=>number;
export class UpdateSession{
  private readonly device:Device;
  private readonly release:Release;
  private image:FirmwareImage|undefined;
  private before:SerialPort[]=[];
  private expires=0;
  private phase:'app'|'preparing'|'boot'|'write'|'verify'|'done'|'failed'='app';
  constructor(device:Device, release:Release, privatePort:SerialPort, serial:Serial, clock:Clock=Date.now){
    this.device={...device};this.release=structuredClone(release);
    this.port=privatePort;this.serial=serial;this.clock=clock;
  }
  private port:SerialPort;
  private serial:Serial;
  private clock:Clock;
  get stage(){return this.phase;}
  async start(raw:Uint8Array,reinstall=false){
    if(this.phase!=='app')throw Error('请勿重复开始更新');
    this.phase='preparing';
    try{
      checkTarget(this.device,this.release);
      if(this.release.version===this.device.version&&!reinstall)throw Error('已是当前版本，请先确认重新安装');
      this.image=await verifyImage(raw,this.release,this.device.role);
      if(!matches(this.port,APP_FILTERS))throw Error('选择的端口不正确');
      this.before=await this.serial.getPorts();
      if(!this.before.includes(this.port))throw Error('原设备已断开');
      if(this.before.some(p=>matches(p,BOOT_FILTERS)))throw Error('请先断开其他处于刷写模式的设备');
      await withLine(this.port,async line=>{
        // Ask again on the same open handle. Never use the challenge from the preview.
        const live=parseInfo(await ask(line,'zfu1 info'));checkDevice(this.device,live);
        if(live.state!=='ready')throw Error(stateText[live.state]);
        const reply=await ask(line,'zfu1 boot '+live.nonce);
        if(reply!=='zfu1 ok')throw Error('设备未同意进入刷写模式，请检查解锁状态并松开所有按键');
      });
      const limit=this.clock()+6500;
      for(;;){
        if(!(await this.serial.getPorts()).includes(this.port))break;
        if(this.clock()>=limit)throw Error('未能确认原串口退出，已停止。暂未发送固件。');
        await sleep(160);
      }
      this.expires=this.clock()+90000;this.phase='boot';
    }catch(e){this.image=undefined;this.phase='failed';throw e;}
  }
  async findBoot(){
    if(this.phase!=='boot'||this.clock()>=this.expires)throw Error('刷写授权已过期，请重新连接');
    return chooseBoot(this.before,await this.serial.getPorts());
  }
  async write(port:SerialPort,progress:(p:DfuProgress)=>void){
    if(this.phase!=='boot'||this.clock()>=this.expires||!this.image)throw Error('当前无法刷写，请重新连接');
    this.phase='write';
    try{
      const now=await this.serial.getPorts();
      if(now.includes(this.port)||chooseBoot(this.before,now,port)!==port)throw Error('刷写端口已改变');
      await withLine(port,line=>serialDfu(line,this.image!,progress));
      this.phase='verify';
    }catch(e){this.phase='failed';throw e;}
    finally{this.image=undefined;}
  }
  async verify(port:SerialPort){
    if(this.phase!=='verify')throw Error('尚未完成固件发送');
    const current=await inspectDevice(port);
    checkDevice(this.device,current,this.release);this.phase='done';return current;
  }
  async reconnect(){
    if(this.phase!=='verify')throw Error('尚未完成固件发送');
    // Previously granted port on this same board only. A new handle needs user consent.
    const ports=await this.serial.getPorts();
    if(ports.includes(this.port))return this.verify(this.port);
    const apps=ports.filter(p=>matches(p,APP_FILTERS)&&!this.before.includes(p));
    if(apps.length===1)return this.verify(apps[0]);
    return undefined;
  }
}
