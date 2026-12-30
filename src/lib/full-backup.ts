import type {LisMController} from './lism-session.ts';
import {packGamePair,type GamePair} from './game-hold.ts';
import {packMotion,type BallMotion} from './ball-motion.ts';
import {encodeOptions,type DeviceOptions} from './device-options.ts';

type Extra={gameHold?:GamePair;displayFlags?:number;palette?:number;ballMotion?:BallMotion;deviceOptions?:DeviceOptions};
function equal(a:Uint8Array,b:Uint8Array){return a.length===b.length&&a.every((v,i)=>v===b[i]);}
export async function readExtras(c:LisMController):Promise<Extra>{
  const {role,boot,revision}=c.state;
  const release=(await c.diagnostics()).release;
  const result:Extra={};
  if(release>=12)result.gameHold=(await c.gameHold())!.settings;
  if(role!==3 && release>=15)result.displayFlags=await c.readDisplay();
  if(role!==3 && release>=23)result.palette=await c.readPalette();
  if(release>=24){const m=await c.readMotion();if(!m)throw Error('方向设置不可用');result.ballMotion={angle:m.angle,strength:m.strength};}
  if(release>=26)result.deviceOptions=(await c.deviceOptions())!.value;
  if(role!==c.state.role||boot!==c.state.boot||revision!==c.state.revision)throw Error('配置在导出期间有变更，请重试');
  return result;
}
/** Read and validate all independent records before touching the keymap.
 * No bond / enrollment / OTA permissions can be imported. */
export async function planExtras(c:LisMController,b:Extra,current:()=>boolean){
  const {boot,role}=c.state;
  const alive=()=>current()&&c.state.role===role&&c.state.boot===boot;
  const actions:{name:string;apply:()=>Promise<unknown>}[]=[];
  if(b.gameHold!==undefined){
    const value=b.gameHold,w=packGamePair(value),prev=await c.gameHold();
    if(!prev)throw Error('此版本不支持续按');
    if(w!==packGamePair(prev.settings))actions.push({name:'Game 续按',apply:()=>c.saveGameHold(value,prev.settings)});
  }
  for(const screen of [true,false]){
    const value=screen?b.displayFlags:b.palette;
    if(value===undefined)continue;
    if(role===3||!Number.isInteger(value)||value<0||value>(screen?3:1))throw Error('屏幕设置与目标不符');
    const before=await (screen?c.readDisplay():c.readPalette());
    if(before!==value)actions.push({name:screen?'键盘视图':'配色',apply:()=>screen?c.saveDisplay(value,before,alive):c.savePalette(value,before,alive)});
  }
  if(b.ballMotion!==undefined){
    const value=b.ballMotion,w=packMotion(value),prev=await c.readMotion();
    if(!prev)throw Error('此版本不支持方向校正');
    if(w!==packMotion(prev))actions.push({name:'轨迹球校正',apply:()=>c.saveMotion(value,prev,alive)});
  }
  if(b.deviceOptions!==undefined){
    const value=b.deviceOptions,w=encodeOptions(value),prev=await c.deviceOptions();
    if(!prev)throw Error('恢复无线、主机和滚动设置需要 R26 固件');
    if(!equal(w,encodeOptions(prev.value)))actions.push({name:'无线、主机和滚动',apply:()=>c.saveOptions(value,prev,alive)});
  }
  const names=actions.map(a=>a.name);
  return {names,async apply(){
    for(let i=0;i<actions.length;i++){
      try{if(!alive())throw Error('设备或会话已变化');await actions[i].apply();}
      catch(e){throw Error('键位已应用，尚待顶部保存。'+(i?'已确认 '+names.slice(0,i).join('、')+'。':'')+
        '尚未确认 '+names.slice(i).join('、')+'，请重读。'+(e as Error).message);}
    }
  }};
}
