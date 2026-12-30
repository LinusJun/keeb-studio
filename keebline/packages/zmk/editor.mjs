import {behaviorAlias} from './display-keys.mjs';
import {bindingLabel,bindingLegend} from './model.mjs';
/** Keymap changes over the standard ZMK Studio RPC. Changes stay on the keyboard until save(). */
const UNLOCK_REQUIRED=1;
const setErrors={1:"键位编号无效",2:"不支持此动作",3:"参数无效"};
const layerErrors={add:{1:"无法新增层",2:"层数已达上限"},remove:{1:"无法删除层",2:"层编号无效"},move:{1:"无法移动层",2:"层配置无效",3:"目标位置无效"},rename:{1:"无法修改名称",2:"层配置无效"}};
const saveErrors={1:"保存失败",2:"此键盘不支持保存配置",3:"存储空间不足"};
async function call(session,request){
 try{return await session.rpc(request);}
 catch(error){if(error?.condition===UNLOCK_REQUIRED)throw Error("修改前请在键盘上解锁 Studio");throw error;}
}
const toBinding=b=>({behaviorId:b.behaviorId,param1:b.param1>>>0,param2:b.param2>>>0});
/**
 * `raw` gives what the last keymap read already fetched (see readSnapshot onRaw), so opening the
 * editor costs no extra round trips: with fast-keymap every behavior and its parameters come in one call.
 */
export function createZmkEditor(session,{raw=()=>null}={}){
 let behaviors=null,writtenAt;
 async function listBehaviors(){
  if(behaviors)return behaviors;
  const known=raw()?.behaviors;
  if(known?.some(b=>b.metadata?.length))return behaviors=known.map(b=>({id:b.id,name:b.name,alias:behaviorAlias({name:b.name,alias:b.alias}),metadata:b.metadata.map(set=>({param1:set.param1||[],param2:set.param2||[]}))}));
  const ids=(await call(session,{behaviors:{listAllBehaviors:true}})).behaviors?.listAllBehaviors?.behaviors||[];
  if(ids.length>256)throw Error("动作数量超过上限");
  const list=[];
  for(const id of ids){
   const info=(await call(session,{behaviors:{getBehaviorDetails:{behaviorId:id}}})).behaviors?.getBehaviorDetails;
   if(!info)continue;
   const detail={name:info.displayName};
   list.push({id,name:info.displayName,alias:behaviorAlias(detail),metadata:(info.metadata||[]).map(set=>({param1:set.param1||[],param2:set.param2||[]}))});
  }
  return behaviors=list;
 }
 const details=list=>Object.fromEntries(list.map(b=>[b.id,{name:b.name,alias:b.alias}]));
 return{
  listBehaviors,
  async keymap(){
   // The last read is current unless this editor wrote since (raw() is replaced on every read).
   const read=raw();
   if(read?.layers&&read!==writtenAt)return{layers:read.layers.map(l=>({id:l.id,name:l.name,bindings:l.bindings.map(toBinding)}))};
   const map=(await call(session,{keymap:{getKeymap:true}})).keymap?.getKeymap;
   if(!map?.layers?.length)throw Error("无法读取键位");
   return{layers:map.layers.map(l=>({id:l.id,name:l.name,bindings:l.bindings.map(toBinding)}))};
  },
  /** Display label and legend for a binding, in the same form as the snapshot. */
  async describe(binding){const d=details(await listBehaviors());return{label:bindingLabel(binding,d),legend:bindingLegend(binding,d)};},
  async setBinding(layerId,keyPosition,binding){
   const r=(await call(session,{keymap:{setLayerBinding:{layerId,keyPosition,binding}}})).keymap?.setLayerBinding;
   writtenAt=raw();
   if(r)throw Error(setErrors[r]||"修改失败");
  },
  /** How many layers the firmware can hold (including the ones in use) and the longest name. */
  async layerLimits(){
   const read=raw();
   if(read?.availableLayers!==undefined)return{availableLayers:read.availableLayers,maxLayerNameLength:read.maxLayerNameLength};
   const map=(await call(session,{keymap:{getKeymap:true}})).keymap?.getKeymap;
   return{availableLayers:map?.availableLayers??0,maxLayerNameLength:map?.maxLayerNameLength??0};
  },
  /** Adds a layer at the end (ZMK fills it with &trans). Returns its index and contents. */
  async addLayer(){
   const r=(await call(session,{keymap:{addLayer:{}}})).keymap?.addLayer;writtenAt=raw();
   if(!r?.ok?.layer)throw Error(layerErrors.add[r?.err]||layerErrors.add[1]);
   const l=r.ok.layer;return{index:r.ok.index,layer:{id:l.id,name:l.name,bindings:l.bindings.map(toBinding)}};
  },
  async removeLayer(layerIndex){
   const r=(await call(session,{keymap:{removeLayer:{layerIndex}}})).keymap?.removeLayer;writtenAt=raw();
   if(!r?.ok)throw Error(layerErrors.remove[r?.err]||layerErrors.remove[1]);
  },
  /** Puts a removed (not yet saved) layer back. */
  async restoreLayer(layerId,atIndex){
   const r=(await call(session,{keymap:{restoreLayer:{layerId,atIndex}}})).keymap?.restoreLayer;writtenAt=raw();
   if(!r?.ok)throw Error("无法恢复层");
   const l=r.ok;return{id:l.id,name:l.name,bindings:l.bindings.map(toBinding)};
  },
  /** Returns the layer order afterwards (ids). */
  async moveLayer(startIndex,destIndex){
   const r=(await call(session,{keymap:{moveLayer:{startIndex,destIndex}}})).keymap?.moveLayer;writtenAt=raw();
   if(!r?.ok)throw Error(layerErrors.move[r?.err]||layerErrors.move[1]);
   return r.ok.layers.map(l=>l.id);
  },
  async renameLayer(layerId,name){
   const r=(await call(session,{keymap:{setLayerProps:{layerId,name}}})).keymap?.setLayerProps;writtenAt=raw();
   if(r)throw Error(layerErrors.rename[r]||layerErrors.rename[1]);
  },
  async hasUnsavedChanges(){return !!(await call(session,{keymap:{checkUnsavedChanges:true}})).keymap?.checkUnsavedChanges;},
  async save(){const r=(await call(session,{keymap:{saveChanges:true}})).keymap?.saveChanges;if(!r?.ok)throw Error(saveErrors[r?.err]||"保存失败");},
  async discard(){writtenAt=raw();return !!(await call(session,{keymap:{discardChanges:true}})).keymap?.discardChanges;},
 };
}
