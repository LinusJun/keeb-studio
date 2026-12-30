import {useId} from 'react';

/** The two on-board halves in the launcher artwork. External sockets are separate. */
export function LisMPicture(){
  const id=useId().replace(/[^a-zA-Z0-9_-]/g,'');
  return <svg className="max-h-[102px] w-full max-w-[328px]" viewBox="0 0 314 108" aria-hidden="true">
    <defs>
      <linearGradient id={id+'cap'} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#717479"/><stop offset="1" stopColor="#46494e"/></linearGradient>
      <radialGradient id={id+'silver'} cx=".35" cy=".24" r=".85"><stop stopColor="#fff"/><stop offset=".45" stopColor="#c0c5cc"/><stop offset=".87" stopColor="#747882"/><stop offset="1" stopColor="#d0d3d8"/></radialGradient>
    </defs>
    {[0,1].map(side=><g key={side} transform={'translate('+(1+164*side)+' 2)'}>
      <rect width={148} height={104} rx={10} fill="#17181b" stroke="#92969d" strokeWidth={1.5}/>
      {Array.from({length:21},(_,p)=>{
        const row=Math.floor(Math.min(p,15)/5),col=p>=15?p-15:(p%5+side);
        const x=7+23*col,y=8+23*row;
        if(side===1&&p===17)return <circle key={p} cx={x+9.5} cy={y+9.5} r={10.5} fill={'url(#'+id+'silver)'}/>;
        const inset=side===0&&p===18?3:0;
        return <rect key={p} x={x+inset} y={y+inset} rx={3.5} width={19-2*inset} height={19-2*inset} fill={'url(#'+id+'cap)'}/>;
      })}
    </g>)}
  </svg>;
}
