import {LEVELS, type Move} from './ball-tune.ts';

export type BallMotion = {angle:number; strength:number};
export type BallSnapshot = BallMotion & {boot:number; role:number};
export const packMotion = (v:BallMotion) => {
  if(!v || !Number.isInteger(v.angle) || Math.abs(v.angle)>180 || !LEVELS.includes(v.strength))
    throw Error('轨迹球校正参数无效');
  return (v.strength<<16)|(v.angle&65535);
};
export function decodeMotion(bytes:Uint8Array):BallMotion {
  if(bytes.length!==8||bytes[0]!==1||bytes[1]!==4||bytes[2]!==12||bytes[3]!==48)
    throw Error('校正配置格式不兼容');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const result={angle:view.getInt16(4,true),strength:view.getUint16(6,true)};
  packMotion(result);
  return result;
}
export function decodeMoves(b:Uint8Array, token:number, start:number, read:boolean) {
  const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  if(!token || b.length<8 || b[0]!==1 || b[1]>48 || b[1]+b[2]>80 || (b[2] && b[1]!==48)
    || b[3] || v.getUint32(4,true)!==token || b.length!==8+b[1]*5 || (!read && b[1]))
    throw Error('校准记录不完整，请重新测量');
  const moves:Move[]=[];
  for(let p=8;p<b.length;p+=5){
    // The receiver inverts both measured axes when generating its HID report.
    start+=b[p+4];
    moves.push([start,-v.getInt16(p,true),-v.getInt16(p+2,true)]);
  }
  return {moves,remaining:b[2]};
}
