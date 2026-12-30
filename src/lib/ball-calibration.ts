import {parseAxis,axisText} from './lism-pointer.ts';

export type Motion = {x:number; y:number};
export type Axes = {x:string; y:string};

/** Measure the cursor output, which already includes the currently applied factors.
 * Always correct the shorter axis. Never apply a second correction to a draft. */
export function circleEstimate(path:Motion[], applied:Axes) {
  let x=0,y=0,netX=0,netY=0,n=0;
  for(const m of path) {
    if(!Number.isFinite(m.x)||!Number.isFinite(m.y)||!(m.x||m.y))continue;
    x+=Math.abs(m.x);y+=Math.abs(m.y);netX+=m.x;netY+=m.y;n++;
  }
  if(n<60 || x+y<400 || Math.min(x,y)<60 || Math.max(x,y)>6*Math.min(x,y)
     || Math.abs(netX)>x*0.35 || Math.abs(netY)>y*0.35)return;
  const axis=x>y?'y':'x';
  const [num,den]=parseAxis(applied[axis]);
  const factor=Math.max(x,y)/Math.min(x,y);
  const correction=Math.round((num/den)*factor*100)/100;
  if(correction<=0||correction>10)return;
  const [a,b]=parseAxis(String(correction));
  return {...applied,[axis]:axisText(a,b)};
}
