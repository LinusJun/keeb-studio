import type {Appearance,KeyboardColors} from './appearance.ts';

export type ViewBackup = {look:Appearance;colors:KeyboardColors;ball:number};
const hex = (s:unknown):s is string => typeof s==='string' && /^#[0-9a-f]{6}$/i.test(s);
/** Import only supported display values. Do not merge arbitrary JSON into settings. */
export function viewBackup(raw:unknown):ViewBackup|undefined {
  if(!raw || typeof raw!=='object')return;
  const {look:v,colors,ball}=raw as ViewBackup;
  if(!v || ![12,14,19].includes(ball) || !['light','dark','os'].includes(v.theme)
    || !['us','jis'].includes(v.layout) || !['s','m','l'].includes(v.size)
    || !['auto','windows','mac','linux'].includes(v.os) || !['os','reduce','full'].includes(v.motion))return;
  const legend:Appearance['legend']={};
  for(const item of ['hold','combo','macro','tapdance','outside'] as const){
    const c=v.legend?.[item]??(item==='hold'?v.hold:undefined);
    if(c && (hex(c)||['blue','red','green','orange','yellow','purple','teal'].includes(c)))legend[item]=c;
  }
  return {look:{theme:v.theme,layout:v.layout,size:v.size,os:v.os,motion:v.motion,legend,hold:undefined},
    colors:{case:hex(colors?.case)?colors.case:undefined,caps:hex(colors?.caps)?colors.caps:undefined},ball};
}
