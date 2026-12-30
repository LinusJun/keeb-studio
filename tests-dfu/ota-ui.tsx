// Test only. Never compiled into dist or the Android APK.
import {createRoot} from 'react-dom/client';
import {DialogProvider} from '../src/components/Dialog';
import {LisMOta} from '../src/components/LisMOta';
import {LisMController} from '../src/lib/lism-session';
import {pointingStart} from '../src/components/ParamEditor';
import {MODEL_BYTES} from '../src/lib/lism-model';
if(location.origin!=='http://127.0.0.1:4176')throw Error('local test only');
if(pointingStart('msc')!==200)throw Error('LisM scroll unit mismatch');
const stats=(window as any).otaTest={bytes:0,n:0,commits:0,progress:false,misroute:false};
let build=new Uint8Array(8);
const session={custom:async(id:string,codec:any,b:Uint8Array)=>{
  const reply=new Uint8Array(48),r=reply.subarray(32),v=new DataView(reply.buffer);
  [0,151,17,17,4,1,2,MODEL_BYTES].forEach((x,i)=>v.setUint32(4*i,x,true));
  if(b[0]===0)return reply.slice(0,32);
  if(b.length>288||b[0]!==16||b[20]!==3||id!=='linus__lism_v1')throw Error('incorrect destination');
  const q=b.slice(20),op=q[1];stats.n++;
  if(op===6){r.set(build);r[8]=stats.misroute?8:7;}
  else if(op===0){r.set([3,10,98,7,66,0,0,0,7]);r[1]=11-2;}
  else {
    if(q[2]!==66)throw Error('nonce');
    if(op===1){stats.bytes=0;build=q.slice(66,74);}
    if(op===2){
      if(new DataView(q.buffer).getUint32(6,true)!==stats.bytes)throw Error('offset');
      stats.bytes+=q.length-10;
      if(stats.n%80===0)await new Promise(r=>setTimeout(r,5));
    }
    if(op===3)stats.progress=true;
    if(op===4){if(!stats.progress)throw Error('not verified'); stats.commits++;}
    v.setUint32(32,stats.bytes,true);r[4]=66;r[8]=op;r[9]=3;
  }
  return reply;
}};
const c=new LisMController(session as never);
void c.status().then(()=>{
 document.body.innerHTML='<main id="lab" style="padding:16px"></main>';
 createRoot(document.getElementById('lab')!).render(<DialogProvider><LisMOta control={c} disabled={false}/></DialogProvider>);
});
