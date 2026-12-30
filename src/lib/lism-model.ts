/** Schema 2 + R26 schema 3: exact little-endian image shared with firmware studio/model.h. */
export const R7_BYTES = 9940;
export const MODEL_BYTES = R7_BYTES+648+4;
export const R26_BYTES=MODEL_BYTES+832;
export function macroOffset(slot:number,step:number){
  if(slot<0||slot>7||step<0||step>=(slot<4?64:4))throw Error('宏位置无效');
  return step<12 ? R7_BYTES+96+slot*68+20+step*4 : MODEL_BYTES+(slot*52+step-12)*4;
}
export const offsets = {names:16, layers:2064, bindings:2256, combos:7824, holdtap:9872, modules:9912, numerator:9916, denominator:9918, scroll:9920, snap:9922,swapXY:9923,yNumerator:10588,yDenominator:10590};
export const utf8 = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
export class LisMModel {
  readonly bytes: Uint8Array;
  readonly view: DataView;
  constructor(bytes: Uint8Array) {
    if(bytes.length!==MODEL_BYTES && bytes.length!==R26_BYTES)throw Error('LisM 配置长度不兼容');
    this.bytes=bytes.slice();this.view=new DataView(this.bytes.buffer);
    if(this.u32(0)!==0x434d534c || this.u16(4)!==(bytes.length===MODEL_BYTES?2:3) || this.u32(8)!==bytes.length || this.u16(6)>64)throw Error('LisM 配置版本不兼容');
  }
  clone(){return new LisMModel(this.bytes);}
  u16(p:number,v?:number){if(v!==undefined)this.view.setUint16(p,v,true);return this.view.getUint16(p,true);}
  u32(p:number,v?:number){if(v!==undefined)this.view.setUint32(p,v>>>0,true);return this.view.getUint32(p,true);}
  i16(p:number,v?:number){if(v!==undefined)this.view.setInt16(p,v,true);return this.view.getInt16(p,true);}
  i32(p:number,v?:number){if(v!==undefined)this.view.setInt32(p,v,true);return this.view.getInt32(p,true);}
  text(p:number,n:number,value?:string){
    if(value!==undefined){const b=utf8.encode(value);if(b.length>=n || value.includes('\0'))throw Error(`文字最多 ${n-1} 个 UTF-8 字节`);this.bytes.fill(0,p,p+n);this.bytes.set(b,p);}
    const b=this.bytes.subarray(p,p+n),end=b.indexOf(0);if(end<0)throw Error('配置文字没有结束标记');return decoder.decode(b.subarray(0,end));
  }
  names(){return Array.from({length:this.u16(6)},(_,i)=>this.text(offsets.names+i*32,32));}
  nameIndex(name:string){let id=this.names().indexOf(name);if(id>=0)return id;id=this.u16(6);if(id>=64)throw Error('动作名称容量已满');this.text(offsets.names+id*32,32,name);this.u16(6,id+1);return id;}
  binding(p:number){return {name:this.names()[this.u16(p)],param1:this.u32(p+4),param2:this.u32(p+8)};}
  setBinding(p:number,b:{name:string;param1:number;param2:number}){this.u16(p,this.nameIndex(b.name));this.u16(p+2,0);this.u32(p+4,b.param1);this.u32(p+8,b.param2);}
  static position(layer:number,position:number){if(!Number.isInteger(layer)||layer<0||layer>=8||!Number.isInteger(position)||position<0||position>=58)throw Error('键位超出 8 层 × 58 位置');return offsets.bindings+(layer*58+position)*12;}
}
export function changedChunks(before:Uint8Array,after:Uint8Array){
  if(before.length!==after.length)throw Error('配置长度改变');
  const changes:{offset:number;data:Uint8Array}[]=[];
  for(let p=0;p<after.length;){if(before[p]===after[p]){p++;continue;}const start=p;let end=p+1;
    while(end<after.length&&end-start<256){if(before[end]!==after[end])p=end;end++;}
    end=p+1;changes.push({offset:start,data:after.slice(start,end)});p=end;}
  return changes;
}
