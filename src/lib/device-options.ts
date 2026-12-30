/** v1 is independent of the versioned keymap and bond storage. */
export const powers=[8,4,0,-4,-8,-12,-16,-20,-40];
export type DeviceOptions={power:number[]; name:string; maps:number[]; os:number[]; wheel:number[]; reverse:boolean;layerFlash:boolean; layers:number[]};
export type OptionsSnapshot={value:DeviceOptions; token:number; role:number; boot:number};
export function initialOptions():DeviceOptions{
  return {power:[8,8,8],name:'',maps:Array(6).fill(0),os:Array(6).fill(0),
    wheel:[0,0,2,3,4,0,0,0],reverse:false,layerFlash:false,layers:Array(6).fill(0)};
}
export function encodeOptions(v:DeviceOptions){
  const arr=(a:number[],n:number,ok:(x:number)=>boolean)=>Array.isArray(a)&&a.length===n&&Array.from(a).every(x=>Number.isInteger(x)&&ok(x));
  if(!v||typeof v.layerFlash!=="boolean"||typeof v.reverse!=='boolean'||typeof v.name!=='string'||!/^([!-~][ -~]{0,14})?$/.test(v.name)
     || !arr(v.power,3,n=>powers.includes(n)) || !arr(v.maps,6,n=>n>=0&&n<=5) ||
     !arr(v.os,6,n=>n>=0&&n<=5) || !arr(v.wheel,8,n=>[0,2,3,4].includes(n)) ||
     !arr(v.layers,6,n=>n>=0&&n<=8))throw Error('请检查功率、主机规则和滚轮模式。名称支持 1–15 个英文半角字符，留空恢复 LisM。');
  const b=new Uint8Array(48);b[0]=1;b.set(v.power,1);b.set(new TextEncoder().encode(v.name),4);
  b.set(v.maps,20);b.set(v.os,26);b.set(v.wheel,32);b[40]=Number(v.reverse);b.set(v.layers,41);b[47]=Number(v.layerFlash);return b;
}
export function decodeOptions(b:Uint8Array,identity:{role:number;boot:number}):OptionsSnapshot{
  if(b.length!==52 || b[4]!==1)throw Error('需要 R26 或更新固件，原配置保持不变');
  const x=b.subarray(4),d=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const v={power:[5,6,7].map(i=>d.getInt8(i)),name:new TextDecoder().decode(x.slice(4,20)).split('\0')[0],
    maps:[...x.slice(20,26)],os:[...x.slice(26,32)],wheel:[...x.slice(32,40)],reverse:!!x[40],layerFlash:!!x[47],layers:[...x.slice(41,47)]};
  if(encodeOptions(v).some((a,i)=>a!==x[i]))throw Error('设置版本不兼容，暂不写入');
  return {value:v,token:d.getUint32(0,true),role:identity.role,boot:identity.boot};
}
export function decodeRadio(b:Uint8Array){
  if(b.length<16||b[0]!==1||b[1]>5||b[2]>5||b[15]>6||b.length!==16+b[15]*9)throw Error('无线状态数据不完整');
  const d=new DataView(b.buffer,b.byteOffset,b.byteLength);
  return {host:b[1],os:b[2],power:d.getInt8(3),
    links:[4,5,6,7,8].map(i=>b[i]===127?null:d.getInt8(i)),last:b[9],at:d.getUint32(10,true),nameFailed:b[14]!==0,
    incidents:Array.from({length:b[15]},(_,i)=>({type:b[16+i*9],boot:d.getUint32(17+i*9,true),seconds:d.getUint32(21+i*9,true)}))};
}
