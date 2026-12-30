import {LisMModel,offsets as O} from './lism-model.ts';
import type {ToolInfo} from '../../mcp/core/protocol.ts';
export const tools:ToolInfo[]=[
 {name:'get_keyboard',description:'Read hardware role and layer names only. No keystrokes or pairing information.',inputSchema:{type:'object'},annotations:{readOnlyHint:true}},
 {name:'get_layer',description:'Read the 42 static bindings of one layer by index 0..7.',inputSchema:{type:'object',required:['layer'],properties:{layer:{type:'integer',minimum:0,maximum:7}}},annotations:{readOnlyHint:true}},
 {name:'propose_keys',description:'Submit up to 16 plain keyboard HID usage replacements for local preview. Requires explicit human confirmation. Never saves.',inputSchema:{type:'object',required:['keys'],properties:{keys:{type:'array',maxItems:16,items:{type:'object',required:['layer','position','usage'],properties:{layer:{type:'integer',minimum:0,maximum:7},position:{type:'integer',minimum:0,maximum:41},usage:{type:'integer',minimum:4,maximum:164}}}}}}}
];
export function describeLayer(m:LisMModel,i:unknown){
 if(typeof i!=='number'||!Number.isInteger(i)||i<0||i>7)throw Error('需要 0–7 的层号');
 return {layer:i,name:m.text(O.layers+i*24,24),keys:Array.from({length:42},(_,p)=>m.binding(LisMModel.position(i,p)))};
}
export function proposal(m:LisMModel,input:unknown) {
 if(!Array.isArray(input)||!input.length||input.length>16)throw Error('每次预览 1–16 个键位');
 const ids=new Set<number>();
 return input.map(({layer,position,usage}:{layer:number;position:number;usage:number})=>{
   const p=LisMModel.position(layer,position),b=m.binding(p);
   if(ids.has(p)||position>=42||!['kp','key_press'].includes(b.name)||!Number.isInteger(usage)||usage<4||usage>164)throw Error('请选普通按键，每个位置只改一次');
   ids.add(p);
   return {layer,position,usage,previous:b.param1};
 });
}
