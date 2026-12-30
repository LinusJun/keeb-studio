/** keebline emits SOF, escaped payload and EOF in separate stream writes.
 * Submit one complete wire frame to Android, which still uses acknowledged
 * GATT writes and the existing fragment limit. Escaped delimiters remain data. */
export class AndroidFrames {
  private bytes:number[]=[];
  private escaped=false;
  *push(chunk:Uint8Array):Generator<Uint8Array>{
    for(const byte of chunk){
      if(!this.bytes.length && byte!==0xab)throw Error('配置帧起始标记无效');
      if(this.bytes.length===16384)throw Error('配置帧过长');
      this.bytes.push(byte);
      if(this.escaped){this.escaped=false;continue;}
      if(byte===0xac){this.escaped=true;continue;}
      if(byte===0xab && this.bytes.length>1)throw Error('配置帧未结束');
      if(byte===0xad){
        const packet=Uint8Array.from(this.bytes);
        this.bytes=[];
        yield packet;
      }
    }
  }
}

/** The upstream decoder terminates its whole stream on one incomplete frame.
 * Stage just one USB response, preserving the exact escaped wire bytes. A
 * Response is a oneof containing one length-delimited reply or notification.
 * Never repair, merge or synthesize any part of an invalid response. */
export class AndroidUsbReplies {
  private wire:number[]=[];
  private payload:number[]=[];
  private escaped=false;
  reset(){
    this.wire.length=this.payload.length=0;
    this.escaped=false;
  }
  private complete(){
    const p=this.payload;
    if(p[0]!==10 && p[0]!==18)return false;
    for(let i=1,len=0;i<4 && i<p.length;i++){
      len|=(p[i]&127)<<(7*(i-1));
      if(!(p[i]&128))return len>0 && i+1+len===p.length;
    }
    return false;
  }
  *push(chunk:Uint8Array, validate:(payload:Uint8Array)=>boolean):Generator<Uint8Array>{
    for(const b of chunk){
      if(this.wire.length>=16384)this.reset();
      if(!this.escaped && b===0xab){
        this.reset();
        this.wire.push(b);
        continue;
      }
      if(!this.wire.length)continue;
      this.wire.push(b);
      if(this.escaped){
        this.escaped=false;
        if(b<0xab||b>0xad){this.reset();continue;}
        this.payload.push(b);
      }else if(b===0xac){
        this.escaped=true;
      }else if(b===0xad){
        let valid=false;
        if(this.complete()){
          try {valid=validate(Uint8Array.from(this.payload));} catch { /* malformed protobuf */ }
        }
        const packet=valid?Uint8Array.from(this.wire):null;
        this.reset();
        if(packet)yield packet;
      }else this.payload.push(b);
    }
  }
}
