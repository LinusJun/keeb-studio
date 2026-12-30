import {parseDocument,stringify} from 'yaml';
import {displayDefinitions} from '../api/display.mjs';
// Accept the position-based subset of keymap-drawer's ComboSpec. No CSS or code execution.
export function parseDisplayYaml(source){
 if(typeof source!=='string'||source.length>1_000_000)throw Error("视图 YAML 文件过大");
 const doc=parseDocument(source,{uniqueKeys:true});if(doc.errors.length)throw Error(doc.errors[0].message);
 const raw=doc.toJS({maxAliasCount:50})??{};if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error("YAML 顶层必须是映射对象");
 const allowed=['layout','layers','draw_config','combos','behaviors','keys'];for(const k of Object.keys(raw))if(!allowed.includes(k))throw Error(`不支持的项目：${k}`);
 const combos=raw.combos??[];if(!Array.isArray(combos))throw Error("combos 必须是列表");
 const known=['positions','key_positions','p','key','k','layers','l','align','a','offset','o','dendron','d','slide','s','width','w','height','h','rotation','r','hidden'];
 const warnings=[];
 const converted=combos.map((c,i)=>{
  if(!c||typeof c!=='object')throw Error(`组合键${i+1}格式无效`);
  for(const k of Object.keys(c))if(!known.includes(k))throw Error(`组合键${i+1}：不支持的项目 ${k}（请使用键位编号）`);
  const key=c.key??c.k,legend=typeof key==='string'?key:{tap:key?.tap??key?.t??'',hold:key?.hold??key?.h??'',shifted:key?.shifted??key?.s??'',...(key?.category?{category:key.category}:{})};
  return{positions:c.positions??c.key_positions??c.p,key:legend,layers:c.layers??c.l,align:c.align??c.a,offset:c.offset??c.o,slide:c.slide??c.s,dendron:c.dendron??c.d,width:c.width??c.w,height:c.height??c.h,rotation:c.rotation??c.r,hidden:c.hidden};
 });
 if(raw.layout||raw.layers||raw.draw_config)warnings.push("不导入 layout、layers 和 draw_config，布局采用已连接键盘的配置。");
 return{definitions:displayDefinitions({combos:converted,behaviors:raw.behaviors,keys:raw.keys}),warnings};
}
export function exportDisplayYaml(definitions){return stringify(displayDefinitions(definitions),{lineWidth:100});}
export const displayExample=`# 仅供视图使用，不修改固件。键位编号从 0 开始。
combos:
  - p: [0, 1]
    k: Esc
    l: []                 # 留空表示全部层；数字是固件层 ID，字符串是层名
    a: top               # mid / top / bottom / left / right
    o: 0.3               # 相对按键尺寸的间距
# 匹配设备报告的动作名称（例如 &td0）或 zmk:behavior:ID
behaviors:
  '&td0':
    kind: tap-dance
    name: Tab / Esc
    actions:
      - {tap: Tab}        # 自动标为“1 次”
      - {tap: Esc}        # 自动标为“2 次”
# 动作名称未知时，可直接指定键位和层
keys:
  - position: 5
    layers: [Base]
    kind: mod-morph
    name: Esc / Grave
    actions:
      - {label: 普通, tap: Esc}
      - {label: Shift・GUI, tap: Grave}
`;
