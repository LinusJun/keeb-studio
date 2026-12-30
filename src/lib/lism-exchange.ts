import type {ZmkBehavior} from '@4mplelab/keebline-zmk';
import {KH_SCHEMA, type KhKeymap, type KhBinding, toKhExact, fromKh, bindingProblem} from './keyboard-hub.ts';
import {LisMModel as M,offsets as O} from './lism-model.ts';

// The 16 optional module bindings are a private extension to the 42-key layout.
// Layer ids in LisM's fixed schema are also the physical order in a Hub file.
const ids=[0,1,2,3,4,5,6,7];
const aliases:Record<string,string>={key_press:'kp',mod_tap:'mt',layer_tap:'lt',mouse_key_press:'mkp',
  transparent:'trans',to_layer:'to',none:'none',mouse_move:'mmv',mouse_scroll:'msc',momentary_layer:'mo',toggle_layer:'tog'};
const entry=new Set(['layer_tap','lt','mo','momentary_layer','toggle_layer','tog','to','to_layer']);
const portable=new Set(['key','mt','lt','mouse_button','mouse_move','mouse_scroll','none','trans','to','mo','tog']);
function actions(m:M):ZmkBehavior[]{
  return m.names().map((name,id)=>({name,id,alias:Object.hasOwn(aliases,name)?aliases[name]:name,metadata:[]}));
}
function known(b:ZmkBehavior){return Object.values(aliases).includes(b.alias);}
function read(m:M,p:number,all:ZmkBehavior[]):KhBinding{
  const {param1,param2}=m.binding(p),b=all[m.u16(p)];
  if(!b)throw Error('动作表不完整');
  if(!known(b))return {type:'raw',zmk:'&'+b.alias+' '+param1+' '+param2,label:b.name};
  return toKhExact({behavior:b.alias,param1,param2},b,all,new Map(),new Map(),ids);
}
export function exchange(m:M):KhKeymap{
  const all=actions(m);
  return {$schema:KH_SCHEMA,keyboard:'lism',name:'LisM · 42',description:'Eight fixed layers, physical keys only. Use a LisM backup for all settings.',
    layers:ids.map(i=>({name:m.text(O.layers+24*i,24),bindings:Array.from({length:42},(_,j)=>read(m,M.position(i,j),all))}))};
}

export function previewExchange(m:M,input:unknown){
  const doc=input as KhKeymap;
  if(doc?.$schema!==KH_SCHEMA||!/^lism(?:-(?:home|work|right))?$/i.test(doc.keyboard)||!Array.isArray(doc.layers)||doc.layers.length!==8)
    throw Error('请选择 LisM 的八层 KeyboardHub 文件');
  const all=actions(m),next=m.clone(),byLayer:number[]=[],protectedPositions=new Set<number>();
  // A Device hold and Studio unlock on a higher layer can depend on transparent keys above them.
  for(const i of ids)for(let j=0;j<42;j++){
    const b=m.binding(M.position(i,j));
    if(b.name==='studio_unlock'||(entry.has(b.name)&&b.param1===4))protectedPositions.add(j);
  }
  let count=0,skipped=0;
  for(const i of ids){
    const layer=doc.layers[i];let changed=0;
    if(!Array.isArray(layer?.bindings)||layer.bindings.length!==42)throw Error('每层须有 42 个本体位置');
    for(let j=0;j<42;j++){
      const x=layer.bindings[j],p=M.position(i,j);
      if(!x||typeof x.type!=='string')throw Error('键位数据缺失');
      if(!portable.has(x.type)){skipped++;continue;}
      const problem=bindingProblem(x,ids);
      if(problem)throw Error('第 '+i+' 层，位置 '+j+' 无效。'+problem);
      const old=m.binding(p),v=fromKh(x,all),a=v&&all.find(b=>b.alias===v.behavior);
      if(!v||!a||!known(a)||!known(all[m.u16(p)])){skipped++;continue;}
      if(old.name===a.name&&old.param1===v.param1&&old.param2===v.param2)continue;
      if(protectedPositions.has(j)||entry.has(old.name)){
        skipped++;continue;
      }
      if(('usage' in x)&&x.usagePage!=='consumer'&&(x.usage<4||x.usage>231))throw Error('键盘按键码超出范围');
      next.setBinding(p,{name:a.name,param1:v.param1,param2:v.param2});changed++;
    }
    byLayer.push(changed);count+=changed;
  }
  return {next,count,skipped,byLayer};
}
