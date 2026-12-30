import {decodeRadio,encodeOptions,decodeOptions,type DeviceOptions,type OptionsSnapshot} from './device-options.ts';
import {decodeMotion,decodeMoves,packMotion,type BallMotion,type BallSnapshot} from './ball-motion.ts';
import {decodeGameReply,packGamePair,type GamePair} from './game-hold.ts';
import {migrateImage,detachEmptySlots,decodeDiagnostics, decodeAdvanced, encodeAdvanced, decodeHardware, decodeBackup, type Advanced} from './lism-plus.ts';
import {validateLisMPointer, type LisMPointerOptions} from './lism-pointer.ts';
import type {StudioSession} from '@4mplelab/keebline-zmk';
import {R26_BYTES,LisMModel, MODEL_BYTES, offsets as O, changedChunks, utf8} from './lism-model.ts';

// USB1 opts into the receiver's live, session-scoped USB path. It is
// not a credential. Pre-R28 receivers still enforce their original gate.
const USB_CONFIG_V1=0x31425355;
const ID='linus__lism_v1', COMBO='cormoran__runtime_combo', HT='keeb__hold_tap', ZS='zeroshift__v1';
const raw={encode:(b:Uint8Array)=>b,decode:(b:Uint8Array)=>new Uint8Array(b)};
type State={boot:number;revision:number;persisted:number;generation:number;flags:number;role:number;size:number};
const controllers=new WeakMap<StudioSession,LisMController>();
export const lismController=(s:StudioSession|null|undefined)=>s?controllers.get(s):undefined;
const errors:Record<number,string>={114:'请先断开 Chirakey 加密可视化，再重新连接配置。',120:'请先断开 Chirakey 加密可视化，再重新连接配置。',11:'配置尚未加载，请松开按键后重试',13:'请在键盘上解锁 Studio',17:'这个组合已在相同层启用，请更换按键或层',16:'请松开所有按键，等待组合键和模式切换结束后重试',22:'配置参数不合法',28:'配置存储空间不足',95:'当前设备不支持此配置',116:'配置已被其他会话修改，请重新读取',133:'配置已被其他会话修改，请重新读取',134:'当前设备不支持此配置',110:'保存结果尚待确认，请重新读取设备状态',5:'保存或读回失败，结果尚待确认'};

export class LisMController {
  state!:State;
  declare readonly demo?: true;
  private tail=Promise.resolve();
  private current?:LisMModel;
  private readPercent:number|null=null;
  private readListeners=new Set<()=>void>();
  readonly readProgress=()=>this.readPercent;
  readonly onReadProgress=(notify:()=>void)=>{
    this.readListeners.add(notify);
    return ()=>{this.readListeners.delete(notify);};
  };
  private setReadProgress(percent:number|null){
    this.readPercent=percent;
    for(const notify of this.readListeners)notify();
  }
  private defaultTimings?:Uint8Array;
  private names=new Map<number,string>();
  private batch=false;
  readonly session:StudioSession;
  constructor(session:StudioSession,demo=false){this.session=session;if(demo)this.demo=true;}
  private enqueue<T>(job:()=>Promise<T>):Promise<T>{const p=this.tail.then(job,job);this.tail=p.then(()=>{},()=>{});return p;}
  private async command(op:number,offset=0,data:Uint8Array=new Uint8Array(),token=0){
    const b=new Uint8Array(20+data.length),v=new DataView(b.buffer);b[0]=op;b[1]=1;
    v.setUint32(4,this.state?.boot??0,true);v.setUint32(8,this.state?.revision??0,true);v.setUint32(12,offset,true);v.setUint32(16,token,true);b.set(data,20);
    const out=await this.session.custom(ID,raw,b) as Uint8Array;
    if(out.length<32)throw Error('LisM 响应不完整');const r=new DataView(out.buffer,out.byteOffset,out.byteLength),code=r.getInt32(0,true);
    const next={boot:r.getUint32(4,true),revision:r.getUint32(8,true),persisted:r.getUint32(12,true),generation:r.getUint32(16,true),flags:r.getUint32(20,true),role:r.getUint32(24,true),size:r.getUint32(28,true)};
    if(next.size===9940)throw Error("检测到旧版配置，请先升级到 R8 或更新版本，升级时无需清除配对");
    if(![MODEL_BYTES,R26_BYTES].includes(next.size) || ![1,2,3].includes(next.role))throw Error('固件角色或配置格式不兼容');
    const deviceChanged=this.state&&(next.boot!==this.state.boot||next.role!==this.state.role);
    const changed=deviceChanged||(this.state&&next.revision!==this.state.revision);
    if(deviceChanged){this.defaultTimings=undefined;this.names.clear();}
    this.state=next;if(changed)this.current=undefined;
    if(code){
      this.current=undefined;
      const startupFailure=!(next.flags&1) && next.revision===0 && (code===-11||code===-22);
      const message=startupFailure?'扩展配置未启动。若 R12 一直显示修订号 0，请通过 USB 手动刷入对应主控的 R28 UF2，无需清除配对。':errors[-code];
      throw Object.assign(Error(message??`LisM 操作失败（${code}）`),{code});
    }
    return out.slice(32);
  }
  private checkBall(expected:Pick<State,'role'|'boot'>) {
    if(this.state.role!==expected.role||this.state.boot!==expected.boot)
      throw Error('设备已更换或重启，请重新读取轨迹球设置');
  }
  async readMotion(){return this.enqueue(async():Promise<BallSnapshot|null>=>{
    const expected=this.state;
    if(decodeDiagnostics(await this.command(15)).release<24)return null;
    const setting=decodeMotion(await this.command(23));
    this.checkBall(expected);
    return {...setting,boot:expected.boot,role:expected.role};
  });}
  async saveMotion(next:BallMotion, expected:BallSnapshot, valid=()=>true){
    const word=packMotion(next),previous=packMotion(expected);
    return this.enqueue(async()=>{
      this.checkBall(expected);
      if(!valid())throw Error('已取消保存');
      const accepted=decodeMotion(await this.command(24,word,undefined,previous));
      this.checkBall(expected);
      const readback=decodeMotion(await this.command(23));
      this.checkBall(expected);
      if(packMotion(accepted)!==word || packMotion(readback)!==word)
        throw Error('校正保存结果与回读不一致，请重新读取');
      return {...readback,boot:expected.boot,role:expected.role};
    });
  }
  async measureBall(op:25|26|27,token:number,saved:BallSnapshot,time=0,valid=()=>true){
    return this.enqueue(async()=>{
      this.checkBall(saved);
      if(!valid()||!Number.isInteger(token)||token<=0||token>0xffffffff)throw Error('校准已结束');
      const bytes=await this.command(op,op===25?packMotion(saved):0,undefined,token);
      this.checkBall(saved);
      return decodeMoves(bytes,token,time,op===26);
    });
  }
  async status(){await this.command(0);return {...this.state};}
  async inspect(){return this.enqueue(()=>this.status());}
  // USB1 requests a session-local grant. Only the receiver can approve it.
  // Legacy firmware ignores the offset and stays on the physical unlock path.
  private wired=false;
  get wiredConfig(){return this.wired;}
  async beginSession(androidUsb=false){
    this.wired=false;
    if(androidUsb && this.state.role===3)throw Error('USB 直连仅支持 Home 和 Work 接收器');
    const ack=await this.command(10,androidUsb?USB_CONFIG_V1:0);
    if(!ack.length)return;
    if(!androidUsb||ack.length!==4||new DataView(ack.buffer,ack.byteOffset,4).getUint32(0,true)!==USB_CONFIG_V1)
      throw Error('USB 配置握手无效，请重新连接');
    this.wired=true;
  }
  // Firmware offsets are byte addresses. A small record fits in a single response.
  // Only full active images pass into editing and backup; never cache a partial model.
  private async readChunk(op:1|8|12,offset:number,expected:State){
    const b=await this.command(op,offset);
    const now=this.state;
    if(b.length!==Math.min(256,expected.size-offset) || now.boot!==expected.boot || now.role!==expected.role || now.size!==expected.size ||
       now.revision!==expected.revision ||
       (op===12 && (now.generation!==expected.generation || now.persisted!==expected.persisted)))
      throw Error('读取期间配置已变化，请重试');
    return b;
  }
  private async read(){
    await this.command(0);
    const expected=this.state,out=new Uint8Array(expected.size);
    this.setReadProgress(0);
    try{
      for(let p=0;p<out.length;p+=256){
        const chunk=await this.readChunk(1,p,expected);
        out.set(chunk,p);
        this.setReadProgress(Math.floor((p+chunk.length)*100/out.length));
      }
      return new LisMModel(out);
    }finally{this.setReadProgress(null);}
  }
  private async factoryTimings(){
    return this.defaultTimings??=(await this.readChunk(8,O.holdtap,this.state)).slice(0,40);
  }
  private async model(){if(!this.current)this.current=await this.read();return this.current;}
  private async loadNames(){if(this.names.size)return;const found=new Map<number,string>();
    for(let p=0;p<256;p+=7){const b=await this.command(11,p);if(b.length%36)throw Error('动作表响应无效');const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
      for(let q=0;q<b.length;q+=36){const s=b.subarray(q+4,q+36),z=s.indexOf(0);if(z<1)throw Error('动作名称无效');found.set(v.getUint32(q,true),new TextDecoder().decode(s.subarray(0,z)));}if(b.length<252){this.names=found;return;}}
    throw Error('动作表超过容量');
  }
  private binding(m:LisMModel,p:number){const b=m.binding(p),entry=[...this.names].find(([,name])=>name===b.name);if(!entry)throw Error(`固件缺少动作 ${b.name}`);return {behaviorId:entry[0],param1:b.param1,param2:b.param2};}
  private setBinding(m:LisMModel,p:number,b:any){const name=this.names.get(b.behaviorId);if(!name)throw Error('未知动作，不能写入');m.setBinding(p,{name,param1:b.param1??0,param2:b.param2??0});}
  private async mutate(fn:(m:LisMModel)=>void){
    const old=await this.model(),next=old.clone();fn(next);const chunks=changedChunks(old.bytes,next.bytes);if(!chunks.length)return;
    const tokenData=await this.command(2);if(tokenData.length!==4)throw Error('编辑凭据无效');const token=new DataView(tokenData.buffer,tokenData.byteOffset,4).getUint32(0,true);
    try{for(const chunk of chunks)await this.command(3,chunk.offset,chunk.data,token);await this.command(4,0,new Uint8Array(),token);this.current=next;}
    catch(e){this.current=undefined;try{await this.command(9,0,new Uint8Array(),token);}catch{}throw e;}
  }
  private async persist(){if(this.batch)return;await this.command(5);if((this.state.flags&14)||this.state.persisted!==this.state.revision)throw Error('设备尚未确认保存完成');}
  async save(){return this.enqueue(()=>this.persist());}
  async discard(){return this.enqueue(async()=>{await this.command(6);this.current=undefined;});}
  private async checkReplace(expected:State | undefined, valid:()=>boolean){
    const now=await this.status();
    if(!valid() || (expected && (now.boot!==expected.boot || now.role!==expected.role || now.size!==expected.size || now.role!==expected.role || now.revision!==expected.revision || now.generation!==expected.generation)))
      throw Error('设备或配置已变化，请重新读取后再确认');
    if(this.batch || !(now.flags&1) || (now.flags&14))throw Error('配置未就绪、正在保存或有未保存的更改，请先处理后再试');
  }
  async loadDefaults(expected=this.state,valid=()=>true){return this.enqueue(async()=>{
    await this.checkReplace(expected,valid);await this.command(7);this.current=undefined;
  });}
  async ota(data:Uint8Array){return this.enqueue(async()=>{
    if(this.demo || this.batch || !(this.state.flags&1) || (this.state.flags&14))throw Error('请连接已就绪的真机，保存或放弃更改后再升级');
    if(data.length<10 || data.length>266)throw Error('升级请求长度错误');
    if(this.wired && data[0]!==this.state.role)throw Error('USB 更新只允许当前直连的接收器');
    const answer=await this.command(16,this.wired?USB_CONFIG_V1:0,data);
    if(answer.length!==16)throw Error('未收到固件升级响应，请核对两端是否已安装 R10 或以上固件');
    return answer;
  });}
  async gameHold(){return this.enqueue(async()=>{
    const diag=decodeDiagnostics(await this.command(15));
    if(diag.release<12)return null;
    return {...decodeGameReply(await this.command(17)),release:diag.release};
  });}
  async saveGameHold(value:GamePair,previous:GamePair){return this.enqueue(async()=>{
    if(this.batch)throw Error('请等当前保存操作结束');
    const word=packGamePair(value),before=packGamePair(previous);
    const reply=decodeGameReply(await this.command(18,word,new Uint8Array(),before));
    if(packGamePair(reply.settings)!==word)throw Error('续按设置应答不匹配，请重新读取');
    const saved=decodeGameReply(await this.command(17));
    if(packGamePair(saved.settings)!==word)throw Error('续按设置读回不匹配，请重新读取');
    return saved;
  });}
  private async screenFlags(op:19|20|21|22,next=0,expected=0){
    const {role,boot}=this.state;
    if(role!==1 && role!==2)throw Error('此设置仅适用于 Home 和 Work 接收器');
    const data=await this.command(op,next,new Uint8Array(),expected);
    if(this.state.boot!==boot||this.state.role!==role)throw Error('接收器已变化，请重新读取');
    const mask=op>=21?1:3;
    if(data.length!==4||data[0]!==1||data[1]!==mask||data[2]>mask||data[3]!==0)
      throw Error('屏幕设置响应无效，请重新读取');
    return data[2];
  }
  async readDisplay(){return this.enqueue(()=>this.screenFlags(19));}
  async readPalette(){return this.enqueue(()=>this.screenFlags(21));}
  async saveDisplay(next:number,expected:number,valid:()=>boolean=()=>true){
    return this.writeScreen(20,next,expected,valid);
  }
  async savePalette(next:number,expected:number,valid:()=>boolean=()=>true){
    return this.writeScreen(22,next,expected,valid);
  }
  private writeScreen(op:20|22,next:number,expected:number,valid:()=>boolean){
    const {boot,role}=this.state;
    const current=()=>valid()&&this.state.boot===boot&&this.state.role===role;
    return this.enqueue(async()=>{
      if(![next,expected].every(n=>Number.isInteger(n)&&n>=0&&n<=(op===22?1:3)))throw Error('屏幕选项无效');
      if(!current())throw Error('请重新连接接收器');
      const applied=await this.screenFlags(op,next,expected);
      if(!current() || applied!==next || await this.screenFlags(op===22?21:19)!==next || !current())
        throw Error('屏幕设置尚未确认，请重新读取');
      return next;
    });
  }
  async streamConsent(next?:boolean,previous?:boolean){return this.enqueue(async()=>{
    if(next!==undefined){
      if(typeof previous!=='boolean'||this.batch)throw Error('请先重读设备状态');
      await this.command(32,+next,undefined,+previous);
    }
    const answer=await this.command(31);
    if(answer.length!==1||answer[0]>1||(next!==undefined&&next!==!!answer[0]))throw Error('输入可视化授权尚未确认');
    return !!answer[0];
  });}
  async deviceOptions(){return this.enqueue(async()=>{
    if(decodeDiagnostics(await this.command(15)).release<26)return null;
    return decodeOptions(await this.command(28),this.state);
  });}
  async radio(){return this.enqueue(async()=>decodeRadio(await this.command(30)));}
  async saveOptions(value:DeviceOptions,prev:OptionsSnapshot,valid=()=>true){return this.enqueue(async()=>{
    this.checkBall(prev);
    if(this.batch||!valid())throw Error('写入已取消，请重新读取');
    const b=encodeOptions(value);
    const echoed=decodeOptions(await this.command(29,0,b,prev.token),this.state);
    this.checkBall(prev);
    const current=decodeOptions(await this.command(28),this.state);
    this.checkBall(prev);
    if(echoed.token!==current.token||encodeOptions(current.value).some((x,i)=>x!==b[i]))throw Error('保存结果不一致，请重新读取');
    return current;
  });}
  async diagnostics(){return this.enqueue(async()=>decodeDiagnostics(await this.command(15)));}
  async layerNames(){return this.enqueue(async()=>{const m=await this.model();return Array.from({length:8},(_,i)=>m.text(O.layers+24*i,24));});}
  async advanced(){return this.enqueue(async()=>decodeAdvanced(await this.model()));}
  async updateAdvanced(patch:Partial<Advanced>, expected?:number){return this.enqueue(async()=>{
    if(expected!==undefined && expected!==this.state.revision)throw Error('配置已变化，请重读后再应用');
    return this.mutate(m=>{
      const previous=decodeAdvanced(m),next={...previous,...patch};
      encodeAdvanced(m,next);
      if(patch.slots)detachEmptySlots(m,previous,next);
    });
  });}
  async hardware(retry=false){return this.enqueue(async()=>decodeHardware(await this.command(13,Number(retry))));}
  async profile(action:1|2|3,slot:number,token:number){return this.enqueue(async()=>{
    if(![1,2,3].includes(action)||!Number.isInteger(slot)||slot<0||slot>=5||!token)throw Error('请刷新蓝牙状态');
    if(this.batch || this.state.flags&14)throw Error('请先保存或放弃待处理的配置');
    await this.command(14,(action<<8)|slot,new Uint8Array(),token);
  });}
  async pointer(){return this.enqueue(async()=>{const m=await this.model();return {numerator:m.u16(O.numerator),denominator:m.u16(O.denominator),yNumerator:m.u16(O.yNumerator),yDenominator:m.u16(O.yDenominator),scroll:m.u16(O.scroll),snap:!!m.bytes[O.snap],...(m.bytes[O.swapXY]?{swapXY:true}:{})};});}
  async setPointer(value:LisMPointerOptions){return this.enqueue(()=>this.mutate(m=>{
    validateLisMPointer(value);
    m.u16(O.numerator,value.numerator);m.u16(O.denominator,value.denominator);
    m.u16(O.yNumerator,value.yNumerator??value.numerator);
    m.u16(O.yDenominator,value.yDenominator??value.denominator);
    m.u16(O.scroll,value.scroll);m.bytes[O.snap]=Number(value.snap);
    if(value.swapXY!==undefined)m.bytes[O.swapXY]=Number(value.swapXY);
  }));}
  /** Batch calls acknowledge live changes only. UI must reload on any error. */
  async saveAll(job:()=>Promise<void>){if(this.batch)throw Error('已有保存操作');this.batch=true;try{await job();this.batch=false;await this.save();}finally{this.batch=false;}}
  async proposeKeys(changes: {layer:number;position:number;usage:number}[],expected:State,valid:()=>boolean){
    return this.enqueue(async()=>{
      await this.checkReplace(expected,valid);
      await this.mutate(m=>{
        if(!valid()||!m.names().some(x=>x==='kp'||x==='key_press'))throw Error('请重新连接并确认设备');
        for(const c of changes){
          const p=LisMModel.position(c.layer,c.position);
          if(c.position>=42||!['key_press','kp'].includes(m.binding(p).name)||!Number.isInteger(c.usage)||c.usage<4||c.usage>164)
            throw Error('助手仅可替换本体的普通按键');
          m.setBinding(p,{name:m.binding(p).name,param1:0x70000|c.usage,param2:0});
        }
      });
    });
  }
  async export(){return this.enqueue(async()=>{const m=await this.read();return {format:this.demo?'linus-lism-demo':'linus-lism',schema:m.u16(4),role:this.state.role,model:[...m.bytes],state:{...this.state}};});}
  async import(value:any,expected=this.state,valid=()=>true){return this.enqueue(async()=>{
    if(value?.format!==(this.demo?'linus-lism-demo':'linus-lism'))throw Error('演示和真机备份不能混用，请选择同类型的 LisM 备份');
    if(![1,2,3].includes(value.schema)||!Array.isArray(value.model)||value.model.some((x:unknown)=>!Number.isInteger(x)||Number(x)<0||Number(x)>255))throw Error('不是完整的 LisM 配置备份');
    await this.model();
    if(value.role!==this.state.role)throw Error('备份的 Home／Work／Right 角色不匹配');
    const next=migrateImage(decodeBackup(value.schema,Uint8Array.from(value.model)),this.state.size);
    await this.checkReplace(expected,valid);
    await this.mutate(m=>m.bytes.set(next.bytes));
  });}
  async rpc(request:any){return this.enqueue(async()=>{
    const k=request.keymap;if(!k)return this.session.rpc(request);
    if(k.checkUnsavedChanges){await this.command(0);return {keymap:{checkUnsavedChanges:!!(this.state.flags&2)}};}
    if(k.saveChanges){await this.persist();return {keymap:{saveChanges:{ok:true}}};}
    if(k.discardChanges){await this.command(6);this.current=undefined;return {keymap:{discardChanges:true}};}
    if(k.setLayerBinding){const r=k.setLayerBinding;await this.model();await this.loadNames();await this.mutate(m=>this.setBinding(m,LisMModel.position(r.layerId,r.keyPosition),r.binding));return {keymap:{setLayerBinding:0}};}
    if(k.setLayerProps){const r=k.setLayerProps;LisMModel.position(r.layerId,0);await this.mutate(m=>{m.text(O.layers+r.layerId*24,24,r.name);});return {keymap:{setLayerProps:0}};}
    if(['moveLayer','addLayer','removeLayer','restoreLayer','setActivePhysicalLayout'].some(x=>k[x]))throw Error('LisM 固定保留八层及模块位置，不能增删、换序或切换物理布局');
    return this.session.rpc(request);
  });}
  async custom(id:string,_codec:any,request:any){return this.enqueue(async()=>{
    if(id===ZS)return this.modules(request);
    const m=await this.model();
    const [kind,r]=Object.entries(request)[0] as [string,any];
    if(kind==='save'){await this.persist();return id===HT?this.holdState():{type:'status',value:{affectedCount:1}};}
    if(kind==='discard'){await this.command(6);this.current=undefined;return id===HT?this.holdState():{type:'status',value:{affectedCount:1}};}
    if(id===HT){
      if(['set','reset'].includes(kind)){const i=['mod_tap','layer_tap'].indexOf(r.name);if(i<0)throw Error('未知长按动作');
        if(kind==='reset'){const defaults=await this.factoryTimings();await this.mutate(n=>n.bytes.set(defaults.subarray(i*20,i*20+20),O.holdtap+i*20));}
        else await this.mutate(n=>{const p=O.holdtap+i*20,h=r.params;n.i32(p,h.tappingTermMs);n.i32(p+4,h.quickTapMs);n.i32(p+8,h.requirePriorIdleMs);n.i32(p+12,h.flavor);n.u32(p+16,Number(h.retroTap)|(Number(h.holdWhileUndecided)<<1)|(Number(h.holdWhileUndecidedLinger)<<2)|(Number(h.holdTriggerOnRelease)<<3));});
        if(r.persist)await this.persist();
      }else if(!['list','get'].includes(kind))throw Error('不支持的长按参数请求');return this.holdState();
    }
    if(id===COMBO){
      if(kind==='getGlobalSettings')return {type:kind,value:{settings:{perComboOnly:true,timeoutMs:50,slowRelease:false,maxCombo:32,requirePriorIdleMs:-1}}};
      await this.loadNames();
      const one=(n:LisMModel,i:number)=>{const p=O.combos+i*64,count=n.bytes[p+20];return {index:i,name:n.text(p+32,32),keyPositions:Array.from({length:count},(_,j)=>n.u16(p+12+j*2)),behavior:count?this.binding(n,p):{behaviorId:0,param1:0,param2:0},layerMask:n.u32(p+24),enabled:!!n.bytes[p+21],timeoutMs:n.u16(p+28),requirePriorIdleMs:n.i16(p+30),slowReleaseOverride:n.bytes[p+22],source:count?3:0};};
      if(kind==='listCombos')return {type:kind,value:{combos:Array.from({length:32},(_,i)=>one(m,i)).filter(c=>c.keyPositions.length)}};
      if(!Number.isInteger(r.index)||r.index<0||r.index>=32)throw Error('组合键编号无效');const p=O.combos+r.index*64;
      if(kind==='getCombo')return {type:kind,value:{combo:one(m,r.index)}};
      await this.mutate(n=>{
        if(kind==='setCombo'){if(!Array.isArray(r.keyPositions)||r.keyPositions.length<2||r.keyPositions.length>4)throw Error('组合键需要 2–4 个位置');
          if(new Set(r.keyPositions).size!==r.keyPositions.length)throw Error('组合键位置不能重复');
          const timeout=r.timeoutMs??50,idle=r.requirePriorIdleMs??-1;
          if(!Number.isInteger(timeout)||timeout<5||timeout>2000||!Number.isInteger(idle)||idle< -1||idle>2000)throw Error('判定时间应为 5–2000 ms，空闲时间应为 −1–2000 ms');
          if(r.name!==undefined)n.text(p+32,32,r.name);
          this.setBinding(n,p,r.behavior);n.bytes.fill(0,p+12,p+24);r.keyPositions.forEach((v:number,j:number)=>{LisMModel.position(0,v);n.u16(p+12+j*2,v);});
          n.bytes[p+20]=r.keyPositions.length;n.bytes[p+21]=Number(r.enabled);n.bytes[p+22]=r.slowReleaseOverride??0;n.u32(p+24,r.layerMask??0);n.u16(p+28,timeout);n.i16(p+30,idle);
        }else if(kind==='setComboName')n.text(p+32,32,r.name);
        else if(kind==='deleteCombo')n.bytes.fill(0,p,p+64);
        else throw Error('不支持的组合键请求');
      });if(r.persist)await this.persist();return {type:'status',value:{affectedCount:1}};
    }
    throw Error('该固件尚未实现此功能');
  });}
  private async holdState(){
    const m=await this.model(),defaults=await this.factoryTimings();
    const params=(bytes:Uint8Array,offset:number)=>{
      const v=new DataView(bytes.buffer,bytes.byteOffset+offset,20),f=v.getUint32(16,true);
      return {tappingTermMs:v.getInt32(0,true),quickTapMs:v.getInt32(4,true),
        requirePriorIdleMs:v.getInt32(8,true),flavor:v.getInt32(12,true),retroTap:!!(f&1),
        holdWhileUndecided:!!(f&2),holdWhileUndecidedLinger:!!(f&4),holdTriggerOnRelease:!!(f&8)};
    };
    return {type:'state',value:{holdTaps:['mod_tap','layer_tap'].map((name,i)=>({name,
      defaults:params(defaults,i*20),current:params(m.bytes,O.holdtap+i*20)})),
      hasUnsavedChanges:!!(this.state.flags&2),minMs:50,maxMs:2000}};
  }
  private async modules(request:Uint8Array|number[]){
    const op=request[0],side=request[1],home=this.state.role===1;
    const spec={model:'LisM',central:'right',left:[{label:'4waystick',modes:[[0,'关闭'],[4,'4waystick']]},{label:'JP19',modes:home?[[0,'关闭'],[6,'JP19']]:[[0,'此设备不接摇杆']]},{label:'CirclePad',modes:home?[[0,'关闭'],[7,'CirclePad']]:[[0,'此设备不接摇杆']]}],right:[{label:'轨迹球',modes:[[0,'关闭'],[5,'轨迹球']]}]};
    if(op===0)return utf8.encode(JSON.stringify(spec));if(side!==0&&side!==1)throw Error('模块侧别无效');
    const indexes=side===0?[0,2,3]:[1],ids=side===0?[4,6,7]:[5];
    if(op===2){if(request.length!==indexes.length+2)throw Error('模块数量不匹配');await this.mutate(m=>indexes.forEach((i,j)=>{const value=request[j+2];if(value!==0&&value!==ids[j])throw Error('不支持的模块类型');if(!home&&i>=2&&value)throw Error('只有 Home 支持外接摇杆');m.bytes[O.modules+i]=Number(!!value);}));if(!this.batch)await this.persist();}
    else if(op!==1)throw Error('不支持的模块操作');
    const m=await this.model(),saved=await this.readChunk(12,O.modules,this.state),out=new Uint8Array(4+indexes.length*2);
    indexes.forEach((i,j)=>{out[4+j]=saved[i]?ids[j]:0;out[4+indexes.length+j]=m.bytes[O.modules+i]?ids[j]:0;});return out;
  }
}
export async function wrapLisMSession(session:StudioSession,demo=false,androidUsb=false):Promise<StudioSession>{
  if(!session.find(ID)){
    if(androidUsb)throw Error('没有找到 LisM 配置服务，请核对接收器固件');
    return session;
  }
  const control=new LisMController(session,demo);
  let phase='接收器状态';
  try {
    await control.status();
    phase='配置会话';
    await control.beginSession(androidUsb);
  }catch(error){
    if(androidUsb && error instanceof Error && error.message==='通信超时')
      throw Error('USB 已识别 LisM，确认'+phase+'超时。请重新连接接收器。');
    throw error;
  }
  const virtual=[COMBO,HT,ZS];
  const wrapped:StudioSession={...session,name:'LisM',rpc:r=>control.rpc(r),find:id=>virtual.includes(id)?{identifier:id}:session.find(id),
    custom:(id,codec,r)=>virtual.includes(id)?control.custom(id,codec,r):session.custom(id,codec,r),subscribe:(id,cb)=>virtual.includes(id)?()=>{}:session.subscribe(id,cb)};
  controllers.set(wrapped,control);return wrapped;
}
