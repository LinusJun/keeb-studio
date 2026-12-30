import {encodeOptions,initialOptions,decodeOptions} from './device-options.ts';
import {decodeMotion} from './ball-motion.ts';
import sampleRolls from '../../test/fixtures/ball-19mm-hood-v2.json' with {type:'json'};
import {CLIENT_RELEASE} from './client-release.ts';
import {packGamePair,unpackGamePair} from './game-hold.ts';
import type {StudioSession} from '@4mplelab/keebline-zmk';
import type {KeyboardDefinition} from './definitions.ts';
import {demoKeymap, mockSession} from './mock-session.ts';
import {mockSettings} from './mock-settings.ts';
import {LisMModel, R26_BYTES as MODEL_BYTES, offsets as O, utf8} from './lism-model.ts';
import {wrapLisMSession} from './lism-session.ts';

import {factoryAdvanced,encodeAdvanced,decodeAdvanced} from './lism-plus.ts';
const ID = 'linus__lism_v1';

/**
 * Local Home session. Only the transport and the initial action table are simulated.
 * All editing, image transfers, backup boundaries, and save/discard use LisMController.
 * No browser persistence and no calls to a physical Studio session.
 */
export async function openLisMDemo(definition: KeyboardDefinition): Promise<StudioSession> {
  if (definition.id !== 'lism' || definition.logicalKeyCount !== 58) throw Error('演示键位不匹配');
  // Retain the legacy name in the demo dictionary so a verified R8–R10
  // demo backup can still show its binding until it is cleared. Not assignable.
  const metadata = mockSession(definition);
  const made = demoKeymap(definition, 58);
  // The generic demo advertises optional actions absent from the LisM build.
  for (const name of made.ids.keys()) {
    if (['sled','bt_hold'].includes(name) || name.startsWith('els_')) made.ids.delete(name);
  }
  const table = [...made.ids].map(([name, id]) => ({name, id}));
  const initial = new Uint8Array(MODEL_BYTES), header = new DataView(initial.buffer);
  header.setUint32(0, 0x434d534c, true); header.setUint16(4, 3, true); header.setUint32(8, MODEL_BYTES, true);
  const defaults = new LisMModel(initial);
  encodeAdvanced(defaults,factoryAdvanced());
  let selected=0, paired=3, online=1, challenge=0;
  const bind = (offset: number, b: {behaviorId:number;param1:number;param2:number}) => {
    const item = table.find(x => x.id === b.behaviorId);
    if (!item) throw Error('演示缺少按键动作');
    defaults.setBinding(offset, {name:item.name, param1:b.param1, param2:b.param2});
  };
  for (const layer of made.layers) {
    defaults.text(O.layers + layer.id * 24, 24, layer.name);
    layer.bindings.forEach((b, i) => bind(LisMModel.position(layer.id, i), b));
  }
  const settings = mockSettings(made.ids);
  for (const c of settings.cormoran__runtime_combo({listCombos:{}}).value.combos) {
    const p = O.combos + c.index * 64;
    bind(p, c.behavior);
    c.keyPositions.forEach((key:number, j:number) => defaults.u16(p + 12 + 2*j, key));
    defaults.bytes.set([c.keyPositions.length, Number(c.enabled), c.slowReleaseOverride], p + 20);
    defaults.u32(p + 24, c.layerMask); defaults.u16(p + 28, c.timeoutMs);
    defaults.i16(p + 30, c.requirePriorIdleMs); defaults.text(p + 32, 32, c.name);
  }
  for (const [i, row] of settings.keeb__hold_tap({list:{}}).value.holdTaps.entries()) {
    const h = row.defaults, p = O.holdtap + 20*i;
    [h.tappingTermMs,h.quickTapMs,h.requirePriorIdleMs,h.flavor].forEach((v,j) => defaults.i32(p + 4*j,v));
    defaults.u32(p + 16, Number(h.retroTap) | Number(h.holdWhileUndecided)<<1 |
      Number(h.holdWhileUndecidedLinger)<<2 | Number(h.holdTriggerOnRelease)<<3);
  }
  defaults.bytes.set([1,1,1,1], O.modules);
  defaults.u16(O.yNumerator,1);defaults.u16(O.yDenominator,1);defaults.u16(O.numerator,1); defaults.u16(O.denominator,1); defaults.u16(O.scroll,16); defaults.bytes[O.snap]=1;

  function check(m:LisMModel) {
    const names=m.names(), combos:{keys:string;mask:number}[]=[];
    if(!names.length || new Set(names).size!==names.length || names.some(n=>!made.ids.has(n))) throw Error('演示动作表不兼容');
    for(let l=0;l<8;l++){
      m.text(O.layers+l*24,24);
      for(let k=0;k<58;k++)if(!names[m.u16(LisMModel.position(l,k))])throw Error('演示键位无效');
    }
    for(let i=0;i<32;i++){
      const p=O.combos+64*i,n=m.bytes[p+20],enabled=m.bytes[p+21],mask=m.u32(p+24);
      m.text(p+32,32);
      if(n>4 || enabled>1 || (enabled && n<2) || mask>255 || m.bytes[p+22]>2)throw Error('演示组合键无效');
      if(!n)continue;
      const positions=Array.from({length:n},(_,k)=>m.u16(p+12+2*k));
      if(!names[m.u16(p)] || positions.some(k=>k>=58) || new Set(positions).size!==n ||
        m.u16(p+28)<5 || m.u16(p+28)>2000 || m.i16(p+30)< -1 || m.i16(p+30)>2000)throw Error('演示组合键参数无效');
      if(!enabled)continue;
      const keys=positions.sort((a,b)=>a-b).join(',');
      if(combos.some(c=>c.keys===keys && (!c.mask || !mask || (c.mask&mask))))throw Error('同层组合键重复');
      combos.push({keys,mask});
    }
    for(const p of [O.holdtap,O.holdtap+20]){
      if(m.i32(p)<50 || m.i32(p)>2000 || [4,8].some(d=>m.i32(p+d)< -1 || m.i32(p+d)>2000)
        || m.u32(p+12)>3 || m.u32(p+16)>15)throw Error('演示长按参数无效');
    }
    if(m.bytes.slice(O.modules,O.modules+4).some(v=>v>1) || m.bytes[O.snap]>1 ||
      [O.numerator,O.denominator,O.yNumerator,O.yDenominator,O.scroll].some(p=>m.u16(p)<1 || m.u16(p)>1000))throw Error('演示模块设置无效');
  }
  check(defaults);
  let active=defaults, saved=defaults, pending:Uint8Array|undefined;
  let motion=0,capture=0,index=0,phase:'v'|'h'='v';
  let screenFlags=1, palette=1;
  let options=encodeOptions(initialOptions()),serial=1;
  let stream=false;
  let game=packGamePair({F:{enabled:true,ms:1500},Z:{enabled:true,ms:1500}});
  let revision=1,persisted=1,generation=1;
  const transport = {
    ...metadata,
    find: (id:string) => id===ID ? {identifier:ID} : null,
    async rpc(request:any){
      if(request.behaviors?.listAllBehaviors) return {behaviors:{listAllBehaviors:{behaviors:table.map(b=>b.id)}}};
      if(!request.keymap?.getKeymap) return metadata.rpc(request);
      const names=active.names();
      const layers=made.layers.map(({id})=>({id,name:active.text(O.layers+24*id,24),
        bindings:Array.from({length:58},(_,pos)=>{
          const p=LisMModel.position(id,pos);
          return {behaviorId:made.ids.get(names[active.u16(p)]),param1:active.u32(p+4),param2:active.u32(p+8)};
        })}));
      return {keymap:{getKeymap:{layers,availableLayers:0,maxLayerNameLength:23}}};
    },
    async custom(id:string,_codec:unknown,b:Uint8Array){
      if(id!==ID)throw Error('此演示没有该功能');
      const op=b[0], offset=new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(12,true);
      let payload:Uint8Array=new Uint8Array();
      const token=new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(16,true);
      switch(op){
        case 31: case 32:
          if(op===32){if(token!==+stream)throw Error('授权已变化');stream=!!offset;}
          payload=Uint8Array.of(+stream);break;
        case 28: case 29: {
          if(op===29){
            if(token!==serial)throw Error('设置已变化，请重新读取');
            decodeOptions(b.subarray(16),{role:1,boot:1});options=new Uint8Array(b.slice(20));serial++;
          }
          payload=new Uint8Array(52);payload.set(options,4);new DataView(payload.buffer).setUint32(0,serial,true);break;
        }
        case 30: payload=Uint8Array.of(1,0,2,options[1],-53,-57,127,127,127,0,0,0,0,0,0,0);break;
        case 23: case 24: {
          if(op===24){
            if(token!==motion)throw Error('校正参数已变化，请重新读取');
            const ack=Uint8Array.of(1,4,12,48,0,0,0,0);
            new DataView(ack.buffer).setUint32(4,offset,true);
            decodeMotion(ack);
            motion=offset;capture=0;
          }
          payload=Uint8Array.of(1,4,12,48,0,0,0,0);
          new DataView(payload.buffer).setUint32(4,motion,true);
          break;
        }
        case 25: case 26: case 27: {
          if(!token || (op===25 ? offset!==motion||(capture && capture!==token) : token!==capture))
            throw Error('演示校准已失效');
          if(op===25){phase=capture===token?'h':'v';capture=token;index=0;}
          if(op===27)capture=0;
          const samples=sampleRolls[phase];
          const count=op===26?Math.min(24,samples.length-index):0;
          payload=new Uint8Array(8+count*5);payload[0]=1;payload[1]=count;
          const view=new DataView(payload.buffer);view.setUint32(4,token,true);
          for(let n=0;n<count;n++,index++){
            const [t,x,y]=samples[index],p=8+5*n;
            view.setInt16(p,-x,true);view.setInt16(p+2,-y,true);
            payload[p+4]=Math.min(255,Math.round(t-(index?samples[index-1][0]:0)));
          }
          break;
        }

        case 0: case 10: break;
        case 1: case 8: case 12:
          payload=(op===1?active:op===8?defaults:saved).bytes.slice(offset,offset+256);break;
        case 2: pending=active.bytes.slice(); payload=Uint8Array.of(1,0,0,0);break;
        case 3: if(!pending)throw Error('演示编辑尚未开始');pending.set(b.subarray(20),offset);break;
        case 4: {
          if(!pending)throw Error('演示编辑尚未开始');
          const next=new LisMModel(pending);check(next);active=next;pending=undefined;revision++;break;
        }
        case 5: saved=active; persisted=revision; generation++;break;
        case 6: active=saved; persisted=++revision;break;
        case 7: active=defaults;revision++;break;
        case 9: pending=undefined;break;
        case 17: case 18: {
          if(op===18){
            if(new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(16,true)!==game)throw Error('续按设置已变化，请重新读取');
            game=packGamePair(unpackGamePair(offset));
          }
          payload=new Uint8Array([1,3,250,0,0,0,0,0]);new DataView(payload.buffer).setUint32(4,game,true);
          break;
        }
        case 21: case 22: {
          if(op===22){
            if(offset>1 || new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(16,true)!==palette)
              throw Error('配色已变化，请重新读取');
            palette=offset;
          }
          payload=Uint8Array.of(1,1,palette,0);
          break;
        }
        case 19: case 20: {
          if(op===20){
            if(offset>3 || new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(16,true)!==screenFlags)
              throw Error('屏幕设置已变化，请重新读取');
            screenFlags=offset;
          }
          payload=Uint8Array.of(1,3,screenFlags,0);
          break;
        }
        case 15: {
          payload=new Uint8Array(184);const v=new DataView(payload.buffer);
          v.setUint32(0,4800,true);payload.set([1,CLIENT_RELEASE,decodeAdvanced(active).brightness,3],8);
          for(const i of [0,1]){
            const p=12+i*43;payload[p]=4;
            for(let j=0;j<4;j++){payload[p+1+5*j]=82-i*13+j;v.setUint32(p+2+5*j,4780-j*600,true);}
          }
          break;
        }
        case 13: {
          payload=new Uint8Array(16);payload.set([selected,paired,online,1,1]);
          const view=new DataView(payload.buffer);view.setUint16(6,decodeAdvanced(active).cpi||1216,true);
          view.setUint32(8,++challenge,true);break;
        }
        case 14: {
          const slot=offset&255,action=offset>>>8;
          if(!challenge || new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(16,true)!==challenge || slot>4)throw Error('请刷新蓝牙状态');
          challenge++;
          if(action===1){selected=slot;online=paired&(1<<slot);}
          else if(action===2)online&=~(1<<slot);
          else if(action===3 && slot===selected){paired&=~(1<<slot);online&=~(1<<slot);}
          else throw Error('只能移除当前槽位');break;
        }
        case 11: {
          const rows=table.slice(offset,offset+7);
          payload=new Uint8Array(rows.length*36);
          rows.forEach(({id,name},i)=>{
            new DataView(payload.buffer).setUint32(i*36,id,true);
            payload.set(utf8.encode(name),i*36+4);
          });
          break;
        }
        default: throw Error('未知演示操作');
      }
      const dirty=active.bytes.some((x,i)=>x!==saved.bytes[i]);
      const out=new Uint8Array(32+payload.length), v=new DataView(out.buffer);
      [0,1,revision,persisted,generation,dirty?3:1,1,MODEL_BYTES].forEach((n,i)=>v.setUint32(4*i,n,true));
      out.set(payload,32);return out;
    },
  } as unknown as StudioSession;
  return wrapLisMSession(transport,true);
}
