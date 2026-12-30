/** Auxiliary v1 record. Kept separate from the R8+ layout and its snapshots. */
export type GameKey = {enabled:boolean; ms:number};
export type GamePair = {F:GameKey; Z:GameKey};
export type GameReply = {settings:GamePair; windowMs:number};
const packKey = ({enabled,ms}:GameKey) => {
  if(typeof enabled!=='boolean' || !Number.isInteger(ms) || ms<500 || ms>5000 || ms%100)
    throw Error('续按时间须为 0.5–5 秒，步长 0.1 秒');
  return ms | (enabled?0x8000:0);
};
export const packGamePair = (pair:GamePair) => (packKey(pair.F) | (packKey(pair.Z)<<16))>>>0;
export function unpackGamePair(word:number):GamePair {
  const decode=(value:number)=>({enabled:Boolean(value&0x8000),ms:value&0x7fff});
  const pair={F:decode(word),Z:decode(word>>>16)};
  if(packGamePair(pair)!==word)throw Error('无效的续按参数');
  return pair;
}
export function decodeGameReply(b:Uint8Array):GameReply {
  if(b.length!==8||b[0]!==1||b[1]!==3)throw Error('Game 续按协议不匹配');
  const d=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const windowMs=d.getUint16(2,true);
  if(windowMs!==250)throw Error('未知的双击窗口');
  return {windowMs,settings:unpackGamePair(d.getUint32(4,true))};
}
