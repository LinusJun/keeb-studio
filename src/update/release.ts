import {ISSUER} from './issuer.ts';
import type {FirmwareImage} from './serial-dfu.ts';

export const ROLES = ['home','work','right','left','joystick','circlepad'] as const;
export type Role = typeof ROLES[number];
export const names:Record<Role,string> = {
  home:'Home 接收器', work:'Work 接收器', right:'右手 · 轨迹球',
  left:'左手 · 4waystick', joystick:'JP19 摇杆', circlepad:'CirclePad 摇杆'
};
export const START=0x27000, LIMIT=0xe4000, MAX_FILE=(LIMIT-START)*2;
export const PRODUCT='linus-lism', TARGET='xiao_ble', COMPAT=1;
export type ReleaseFile={role:Role;file:string;size:number;sha256:string};
export type Release={
  format:1; product:typeof PRODUCT; board:typeof TARGET; version:number; build:string;
  compat:1; date:string; notes:string; files:ReleaseFile[]
};
export type Device={role:Role;id:string;version:number;build:string;nonce:string;state:'busy'|'dirty'|'locked'|'ready'};
export const imageTag=(role:Role,release:{version:number;build:string})=>
  'LISMFW1|xiao_ble|'+role+'|'+release.version+'|'+release.build+'|27000|e4000|ble1|END';
function requireTrue(ok:unknown,message:string):asserts ok { if (!ok) throw Error(message); }
export function fileOf(r:Release,role:Role){
  const f=r.files.find(f=>f.role===role);
  requireTrue(f,'没有与这块板子匹配的固件');return f;
}
export function validateManifest(r:Release):void {
  requireTrue(r && r.format===1 && r.product===PRODUCT && r.board===TARGET && r.compat===COMPAT,
    '发布清单不适用于这套 LisM BLE 设备');
  requireTrue(Number.isInteger(r.version)&&r.version>=9&&r.version<=255&&
    typeof r.build==='string' && /^[0-9a-f]{16}$/.test(r.build) &&
    typeof r.notes==='string' && r.notes.length<=600 && /^\d{4}-\d\d-\d\d$/.test(r.date),
    '版本或构建标识无效');
  requireTrue(Array.isArray(r.files)&&r.files.length===ROLES.length,'发布清单不完整');
  for(const role of ROLES){
    const f=fileOf(r,role);
    requireTrue(f.file===role+'-r'+r.version+'-'+r.build+'.uf2' &&
      Number.isInteger(f.size) && f.size>=512 && f.size<=MAX_FILE && f.size%512===0 &&
      typeof f.sha256==='string' && /^[0-9a-f]{64}$/.test(f.sha256),'文件名、大小或散列不符合发布规则');
  }
}
export async function signedRelease(payload:string):Promise<Release>{
  requireTrue(payload.length<32000,'发布清单过大');
  const {release,signature}=JSON.parse(payload);
  requireTrue(typeof signature==='string' && signature.length===88,'发布清单缺少有效签名');
  const key=await crypto.subtle.importKey('jwk',ISSUER,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const bytes=Uint8Array.from(atob(signature),c=>c.charCodeAt(0));
  requireTrue(bytes.length===64 && await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes,
    new TextEncoder().encode(JSON.stringify(release))),'固件发布签名不匹配，已停止更新');
  validateManifest(release);
  return release;
}
export function parseInfo(line:string):Device {
  requireTrue(line.startsWith('zfu1 info ') && line.length<=288,'所选串口没有返回 LisM 更新信息');
  const p:Record<string,string>=Object.create(null);
  for(const item of line.slice(10).split(';')){
    const j=item.indexOf('='),k=item.slice(0,j);
    requireTrue(j>0 && !Object.hasOwn(p,k),'设备返回的信息不完整');p[k]=item.slice(j+1);
  }
  requireTrue(p.product===PRODUCT && p.compat==='1' && p.bootloader==='adafruit-nrf52' &&
    ROLES.some(r=>p.side===r),'固件系列或设备角色不匹配');
  requireTrue(p.fwid==='0123','这块板子的 SoftDevice 与目标 S140 7.3.0 不匹配，不可刷写');
  const role=p.side as Role,version=Number(p.version),build=p.image?.split('|')[4];
  requireTrue(Number.isInteger(version)&&version>=9 && version<=255 && String(version)===p.version &&
    /^[a-f0-9]{16}$/.test(build) && p.image===imageTag(role,{version,build}) &&
    /^[0-9a-f]{16}$/.test(p.id)&&/^[0-9a-f]{8}$/.test(p.nonce) &&
    ['ready','locked','dirty','busy'].includes(p.state),'无法核实固件身份');
  return {role,id:p.id,version,build,nonce:p.nonce,state:p.state as Device['state']};
}
export function checkTarget(d:Device,r:Release){
  requireTrue(r.version>=d.version,'这台设备比网页中的版本更新，已阻止降级。请刷新网页。');
  requireTrue(r.version!==d.version||r.build===d.build,'同版号存在不同构建，已阻止覆盖。请发布新版本号。');
  return fileOf(r,d.role);
}
export function checkDevice(a:Device,b:Device,release?:Release) {
  requireTrue(a.id===b.id && a.role===b.role,'当前接入的设备与之前不同，请重新连接原设备');
  const expected=release??a;
  requireTrue(b.version===expected.version && b.build===expected.build,
    release?'回读版本与目标版本不同，尚未确认更新成功':'设备版本已变化，请重新连接');
}
export function decodeImage(raw:Uint8Array,r:Release,role:Role):FirmwareImage{
  const f=fileOf(r,role);
  requireTrue(raw.length===f.size && raw.length>0 && raw.length<=MAX_FILE && raw.length%512===0,'固件长度异常');
  const v=new DataView(raw.buffer,raw.byteOffset,raw.byteLength),total=raw.length/512;
  const data=new Uint8Array(total*256), seen=new Set<number>();
  for(let off=0;off<raw.length;off+=512){
    const word=(i:number)=>v.getUint32(off+i,true),addr=word(12),n=word(20);
    requireTrue(word(0)===0x0a324655 && word(4)===0x9e5d5157 && word(508)===0x0ab16f30 &&
      word(8)===0x2000 && word(28)===0xada52840 && word(16)===256,'UF2 格式或芯片类型不匹配');
    requireTrue(n<total && !seen.has(n) && word(24)===total && addr===START+n*256 && addr+256<=LIMIT,
      'UF2 数据块重复、缺失或越过应用分区');
    seen.add(n);
    data.set(raw.subarray(off+32,off+288),n*256);
  }
  const vectors=new DataView(data.buffer),sp=vectors.getUint32(0,true),reset=vectors.getUint32(4,true);
  requireTrue(sp>=0x20000000&&sp<=0x20040000&&!(sp%8)&&reset%2===1&&reset>START&&reset<START+data.length,
    '应用入口地址异常');
  const text=new TextDecoder('latin1').decode(data);
  const marker=imageTag(role,r);
  requireTrue(text.includes(marker+'\0')&&text.indexOf('LISMFW1|')===text.lastIndexOf('LISMFW1|'),
    '固件中的设备角色或构建标识不匹配');
  return {start:START,data};
}
export async function verifyImage(raw:Uint8Array,r:Release,role:Role){
  const f=fileOf(r,role);
  requireTrue(raw.byteLength===f.size && raw.byteLength<=MAX_FILE,'固件大小不匹配');
  const copy=raw.slice();
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',copy)),b=>b.toString(16).padStart(2,'0')).join('');
  requireTrue(sha===f.sha256,'固件 SHA-256 校验未通过');
  return decodeImage(copy,r,role);
}
export async function fetchBounded(base:URL,file:string,limit:number){
  const url=new URL(file,base);
  requireTrue(url.origin===base.origin && url.href===base.href+file && /^[A-Za-z0-9.-]+$/.test(file),'资源路径无效');
  const res=await fetch(url,{cache:'no-store',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
  requireTrue(res.ok && res.body && Number(res.headers.get('content-length')??0)<=limit,'无法取得发布文件，请刷新或使用本地升级包');
  const reader=res.body.getReader(), buffer=new Uint8Array(limit);let count=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      if(count+value.length>limit){await reader.cancel();throw Error('下载数据超出上限');}
      buffer.set(value,count);count+=value.length;
    }
  }finally{reader.releaseLock();}
  return buffer.slice(0,count);
}
