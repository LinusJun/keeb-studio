// LisM with the 19 mm ball and 4waystick. Kept inline for offline installations.
export function Keyboard(){
  return <svg className="keyboard" viewBox="0 0 356 134" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="slate" x2="0" y2="1"><stop stopColor="#425262"/><stop offset="1" stopColor="#23313f"/></linearGradient>
      <radialGradient id="ball" cx=".32" cy=".22" r=".85"><stop stopColor="#ffffff"/><stop offset=".55" stopColor="#c2d1dc"/><stop offset="1" stopColor="#778b9f"/></radialGradient>
    </defs>
    {[false,true].map(right=><g key={+right} transform={right?'translate(202,21) rotate(5 76 50)':'translate(4,21) rotate(-5 76 50)'}>
      <rect y="5" width="150" height="99" rx="9" fill="#111b29"/>
      <rect width="150" height="99" rx="9" fill="#22303c" stroke="#101d29" strokeWidth="2"/>
      <rect x={right?6:123} y="6" width="21" height="64" rx="4" fill="#536576"/>
      {Array.from({length:15},(_,i)=><g key={i} transform={'translate('+((right?31:6)+23*(i%5))+','+(6+22*Math.floor(i/5))+')'}>
        <rect width="20" height="20" rx="4" fill="#101d29"/>
        <rect width="20" height="18" rx="4" fill="url(#slate)" stroke="#607181" strokeWidth=".75"/>
      </g>)}
      {[0,1,2,3,4,5].map(i=>right&&(i===2||i===3)||!right&&i===3?null:<rect key={i} x={6+23*i} y="74" width="21" height="19" rx="4" fill={i===(right?4:1)?(right?'#4ed1d5':'#ffb979'):'url(#slate)'} stroke="#748799" strokeWidth=".75"/>)}
      {right?<><circle cx="76" cy="82" r="18" fill="#101d29"/><circle cx="76" cy="80" r="16" fill="url(#ball)"/></>:<><circle cx="85" cy="84" r="10" fill="#101d29"/><circle cx="85" cy="81" r="7" fill="#71869b" stroke="#909eac"/></>}
    </g>)}
    <g transform="translate(157,5)">
      <path d="M21 0V10" stroke="#415468" strokeWidth="5"/>
      <rect y="8" width="42" height="36" rx="8" fill="#17283c" stroke="#4d6176" strokeWidth="2"/>
      <path d="M6 16h30m-30 4h18m-18 4h18m-18 4h18m5-4h7m-7 4h7" stroke="#69c8e3" strokeWidth="2"/>
      <circle cx="10" cy="35" r="3.1" stroke="#50dec8" strokeWidth="2"/>
      <circle cx="19" cy="35" r="3.1" stroke="#50dec8" strokeWidth="2"/>
      <rect x="27" y="33" width="9" height="4" rx="1" fill="#69c8e3"/>
    </g>
  </svg>;
}
