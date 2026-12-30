import {CLIENT_RELEASE} from './client-release.ts';
import {macroOffset,R26_BYTES,LisMModel, MODEL_BYTES, R7_BYTES, offsets as O} from './lism-model.ts';

export type Sequence={name:string;interval:number;steps:number[]};
export type Advanced={
  cpi:number;idle:number;sleep:number;dimAfter:number;ledMode:number;ledPower:number;color:number;
  brightness:number;dim:number;page:number;auto:number;aliases:string[];slots:Sequence[];profileLayers:number[];
};
export const factoryAdvanced=():Advanced=>({
  cpi:0,idle:300,sleep:120,dimAfter:0,ledMode:0,ledPower:100,color:7,brightness:90,dim:15,page:0,auto:0,
  aliases:Array(5).fill(''),profileLayers:Array(5).fill(0),slots:Array.from({length:8},(_,i)=>({name:'',interval:i<4?30:200,steps:[]})),
});
const base=R7_BYTES;
function range(n:number,lo:number,hi:number){
  if(!Number.isInteger(n)||n<lo||n>hi)throw Error('请输入 '+lo+' 至 '+hi+' 之间的整数');
}
export function encodeAdvanced(m:LisMModel,a:Advanced){
  if(a.cpi!==0){range(a.cpi,608,4826);if(a.cpi%38)throw Error('硬件 CPI 需要按 38 递增');}
  range(a.idle,10,3600);range(a.sleep,0,1440);
  if(a.sleep && a.sleep*60<=a.idle)throw Error('深度休眠时间需要长于空闲时间');
  range(a.dimAfter,0,3600);range(a.ledMode,0,2);range(a.ledPower,0,100);range(a.color,1,7);
  range(a.brightness,5,100);range(a.dim,0,100);range(a.page,0,1);range(a.auto,0,6);
  if(a.profileLayers.length!==5||a.slots.length!==8||a.aliases.length!==5)throw Error('槽位数量不正确');
  const extended=m.bytes.length===R26_BYTES;
  m.bytes.fill(0,base,base+648);if(extended)m.bytes.fill(0,MODEL_BYTES);
  [a.cpi,a.idle,a.sleep,a.dimAfter].forEach((v,i)=>m.u16(base+i*2,v));
  m.bytes.set([a.ledMode,a.ledPower,a.color,a.brightness,a.dim,a.page,a.auto],base+8);
  a.aliases.forEach((s,i)=>m.text(base+16+i*16,16,s));
  a.profileLayers.forEach((layer,i)=>{range(layer,0,extended?8:7);m.bytes[base+640+i]=layer;});
  a.slots.forEach((s,i)=>{
    range(s.interval,i<4?10:80,1000);range(s.steps.length,0,i<4?(extended?64:12):4);let held=0;
    const p=base+96+i*68;
    m.text(p,16,s.name);m.u16(p+16,s.interval);m.bytes[p+18]=s.steps.length;
    s.steps.forEach((k,j)=>{
      range(k,1,0xffffffff);
      const code=(k&~0xc00000)>>>0,kind=k&0xc00000;
      if(!(i<4 && k<=2000)){
        if(((code>>>16)&255)!==7||(k&65535)<4||(k&65535)>164||(kind&&(!extended||i>=4)))throw Error('无效的键盘动作');
        if(kind===0x800000&&!held)held=code;
        else if(kind===0x400000&&held===code)held=0;
        else if(kind||(held&&(held&65535)===(code&65535)))throw Error('按下与释放需要成对，按下期间可插入等待或其他轻点');
      }
      m.u32(macroOffset(i,j),k);
    });
    if(held)throw Error('请补上同一个按键的释放动作');
  });
}
export function decodeAdvanced(m:LisMModel):Advanced{
  const b=m.bytes,p=base;
  const a={cpi:m.u16(p),idle:m.u16(p+2),sleep:m.u16(p+4),dimAfter:m.u16(p+6),
    ledMode:b[p+8],ledPower:b[p+9],color:b[p+10],brightness:b[p+11],dim:b[p+12],page:b[p+13],auto:b[p+14],
    profileLayers:[...b.slice(p+640,p+645)],
    aliases:Array.from({length:5},(_,i)=>m.text(p+16+i*16,16)),
    slots:Array.from({length:8},(_,i)=>{
      const s=p+96+i*68;range(b[s+18],0,i<4?(b.length===R26_BYTES?64:12):4);
      return {name:m.text(s,16),interval:m.u16(s+16),steps:Array.from({length:b[s+18]},(_,j)=>m.u32(macroOffset(i,j)))};
    })};
  return a;
}
export function decodeBackup(schema:number,bytes:Uint8Array){
  if(schema===1 && bytes.length===R7_BYTES){
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(v.getUint32(0,true)!==0x434d534c || v.getUint16(4,true)!==1 || v.getUint32(8,true)!==R7_BYTES)throw Error('R7 备份损坏');
    const next=new Uint8Array(MODEL_BYTES);next.set(bytes);
    const h=new DataView(next.buffer);h.setUint16(4,2,true);h.setUint32(8,MODEL_BYTES,true);
    const m=new LisMModel(next);
    m.u16(O.yNumerator,m.u16(O.numerator));m.u16(O.yDenominator,m.u16(O.denominator));
    encodeAdvanced(m,factoryAdvanced());return m;
  }
  if(schema!==2&&schema!==3)throw Error('备份版本不兼容');
  const m=new LisMModel(bytes);if(m.u16(4)!==schema)throw Error("备份版本与配置不一致");
  for(const p of [O.numerator,O.denominator,O.yNumerator,O.yDenominator,O.scroll])range(m.u16(p),1,1000);
  range(m.bytes[O.swapXY],0,1);
  encodeAdvanced(m.clone(),decodeAdvanced(m));return m;
}
export function decodeHardware(b:Uint8Array){
  if(b.length!==16 || b[0]>4)throw Error('设备确认信息不完整');
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  return {active:b[0],paired:b[1],online:b[2],left:b[3],right:b[4],cpi:v.getUint16(6,true),token:v.getUint32(8,true),result:v.getInt32(12,true)};
}
export type Hardware=ReturnType<typeof decodeHardware>;

export function decodeDiagnostics(b:Uint8Array){
  if(b.length!==184 || b[9]<8 || b[9]>CLIENT_RELEASE || b[8]>2 || (b[10]>100 && b[10]!==255) || (b[11]&0xf0)!==0)throw Error('固件状态信息不完整');
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const uptime=v.getUint32(0,true),reason=v.getUint32(4,true);
  return {uptime,reason,output:b[8],release:b[9],brightness:b[10],history:Array.from({length:4},(_,i)=>{
    const p=12+43*i;range(b[p],0,8);
    return {online:!!(b[11]&(1<<i)),samples:Array.from({length:b[p]},(_,j)=>{
      const pct=b[p+1+5*j];range(pct,0,100);
      return {pct,age:Math.max(0,uptime-v.getUint32(p+2+j*5,true))};
    })};
  })};
}
export type Diagnostics=ReturnType<typeof decodeDiagnostics>;

/** Emptying a slot and detaching all of its references form one model patch. */
export function detachEmptySlots(m:LisMModel,previous:Advanced,next:Advanced){
  const emptied=previous.slots.map((slot,i)=>!!slot.steps.length&&!next.slots[i].steps.length);
  if(!emptied.some(Boolean))return;
  const names=m.names();
  const gone=(p:number)=>{
    const name=names[m.u16(p)], index=m.u32(p+4);
    if(index>=4)return false;
    return name==='lism_macro'?emptied[index]:name==='lism_tap'?emptied[index+4]:false;
  };
  for(let i=0;i<8*58;i++){
    const p=O.bindings+i*12;
    if(gone(p))m.setBinding(p,{name:'none',param1:0,param2:0});
  }
  for(let i=0;i<32;i++){
    const p=O.combos+i*64;
    if(m.bytes[p+20] && gone(p))m.bytes.fill(0,p,p+64);
  }
}

export function migrateImage(m:LisMModel,size:number){
  if(size===m.bytes.length)return m;
  if(size!==R26_BYTES||m.bytes.length!==MODEL_BYTES)throw Error('请先升级固件到 R26，旧版无法载入新版宏');
  const b=new Uint8Array(size);b.set(m.bytes);
  const v=new DataView(b.buffer);v.setUint16(4,3,true);v.setUint32(8,size,true);
  return new LisMModel(b);
}
