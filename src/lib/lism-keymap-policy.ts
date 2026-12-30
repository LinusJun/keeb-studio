import type {ZmkBehavior,ZmkBinding} from '@4mplelab/keebline-zmk';

// R11 has shipped SCREEN_NEXT, "Next screen" and screen_next in different reports.
// Match only this device action. Never match HID Page Up/Down or a user's replacement.
export function isScreenAction(b:Pick<ZmkBehavior,'alias'|'name'>){
  return [b.alias,b.name].some(n=>/^(?:&?screen[ _-]?next|next[ _-]?screen)$/i.test(n?.trim()??''));
}

type Row={id:number;bindings:ZmkBinding[]};
export function screenCleanup(layers:Row[],behaviors:ZmkBehavior[]){
  const none=behaviors.find(b=>b.alias==='none'||/^none$/i.test(b.name));
  if(!none)return [];
  const old=new Set(behaviors.filter(isScreenAction).map(b=>b.id));
  return layers.flatMap(l=>l.bindings.flatMap((b,position)=>old.has(b.behaviorId)?
    [{layerId:l.id,position,binding:{behaviorId:none.id,param1:0,param2:0}}]:[]));
}
