import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ROLES, names, signedRelease, checkTarget, fetchBounded, fileOf, verifyImage, type Device, type Release, type Role} from '../src/update/release';
import {UpdateSession,inspectDevice,stateText,APP_FILTERS,BOOT_FILTERS,sleep} from '../src/update/ports';
import type {DfuProgress} from '../src/update/serial-dfu';
import {Keyboard} from './Keyboard';
import './style.css';

const base=new URL('./firmware/',location.href);
const supported=window.isSecureContext && 'serial' in navigator && window.top===window.self;
const port=(filters:typeof APP_FILTERS)=>navigator.serial.requestPort({filters});
const message=(e:unknown)=>e instanceof DOMException && e.name==='NotFoundError'?'已取消选择。需要时可以再选择串口。':
  e instanceof DOMException && e.name==='NetworkError'?'无法打开串口。关闭占用它的配置或日志窗口后重试。':
  e instanceof Error?e.message:'操作未完成，请重试。';
type Step='connect'|'preview'|'prepare'|'boot'|'write'|'verify'|'done'|'recover';
const steps=['连接设备','确认版本','写入固件','重启核对'];
const index:Record<Step,number>={connect:0,preview:1,prepare:1,boot:2,write:2,verify:3,done:4,recover:2};
const titles:Record<Step,string>={
  connect:'通过 USB 连接',preview:'确认更新',prepare:'正在核对设备和固件',boot:'选择刷写端口',
  write:'正在写入固件',verify:'等待设备重新连接',done:'更新完成',recover:'更新未完成'
};
async function readRelease(){
  if(!window.isSecureContext || location.protocol==='file:')throw Error('请使用 HTTPS 网页，或用安装包中的启动脚本打开本地网页。');
  return signedRelease(new TextDecoder().decode(await fetchBounded(base,'firmware.json',32000)));
}
function Update(){
  const [release,setRelease]=useState<Release>();
  const [device,setDevice]=useState<Device>();
  const [step,setStep]=useState<Step>('connect');
  const [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [progress,setProgress]=useState<DfuProgress>();
  const [agree,setAgree]=useState(false);
  const [first,setFirst]=useState(false);
  const job=useRef(false), original=useRef<SerialPort|null>(null), session=useRef<UpdateSession|null>(null);
  const active=step==='prepare'||step==='boot'||step==='write'||step==='verify';
  const same=device && release && device.version===release.version;
  const pct=progress?Math.floor(progress.sent/progress.total*100):0;

  async function run(action:()=>Promise<void>){
    if(job.current)return;
    job.current=true;setBusy(true);setError('');
    try{await action();}
    catch(e){setError(message(e));}
    finally{job.current=false;setBusy(false);}
  }
  function check(){return run(async()=>{setRelease(undefined);setRelease(await readRelease());});}
  useEffect(()=>{void check();},[]);
  useEffect(()=>{
    if(!active)return;
    const guard=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    addEventListener('beforeunload',guard);return ()=>removeEventListener('beforeunload',guard);
  },[active]);
  function reset(){
    original.current=null;session.current=null;
    setDevice(undefined);setStep('connect');setAgree(false);setProgress(undefined);setError('');setFirst(false);
    void check();
  }
  async function connect(){
    if(!release)return;
    const p=await port(APP_FILTERS);
    const d=await inspectDevice(p);
    // The page may have been left open across a release. Refresh before
    // showing a confirmation so the user consents to the exact signed image.
    const current=await readRelease();
    if(current.version<release.version || (current.version===release.version && current.build!==release.build))
      throw Error('网页可用版本发生冲突，请刷新页面后重试。');
    setRelease(current);
    checkTarget(d,current);
    original.current=p;setDevice(d);setAgree(false);setStep('preview');setFirst(false);
  }
  function finish(d:Device){setDevice(d);setStep('done');setError('');}
  async function send(boot:SerialPort){
    const s=session.current!;
    setStep('write');
    try{await s.write(boot,setProgress);}
    catch(e){setStep('recover');throw e;}
    setStep('verify');
    for(let n=0;n<9;n++){
      await sleep(850);
      const d=await s.reconnect();
      if(d){finish(d);return;}
    }
  }
  async function begin(){
    if(!agree||!release||!device||!original.current)return;
    setStep('prepare');
    const s=new UpdateSession(device,release,original.current,navigator.serial);
    session.current=s;
    try{
      const f=checkTarget(device,release);
      const bytes=await fetchBounded(base,f.file,f.size);
      await s.start(bytes,!!same);
    }catch(e){setStep('preview');setAgree(false);throw e;}
    setStep('boot');
    try{
      for(let n=0;n<4;n++){
        await sleep(600);
        const boot=await s.findBoot();
        if(boot)return send(boot);
      }
    }catch(e){setStep('recover');throw e;}
  }
  async function download(role:Role){
    if(!release||step!=='connect')return;
    const f=fileOf(release,role),bytes=await fetchBounded(base,f.file,f.size);
    await verifyImage(bytes,release,role);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    a.download=f.file;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
  }
  return <>
    <header><div className="wrap"><b className="wordmark">LisM</b><span className="rule"/>固件更新
      <span className="head-note">Prospector 1.69″ · BLE</span>
    </div></header>
    <main className="wrap">
      <section className="intro">
        <div><h1>更新你的 LisM</h1><p>从电脑上的 Chrome 或 Edge 刷写，每次连接一块板子。</p></div>
        <Keyboard/>
      </section>
      <ol>{steps.map((s,i)=><li key={s} className={index[step]>i?'past':index[step]===i?'now':''} aria-current={index[step]===i?'step':undefined}><span>{index[step]>i?'✓':i+1}</span>{s}</li>)}</ol>
      <div className="board">
        <section className="task">
          <h2>{step==='preview'&&same?'已是当前版本':titles[step]}</h2>
          {device&&<div className="identity"><strong>{names[device.role]}</strong><span>设备尾号 {device.id.slice(-4).toUpperCase()}</span><b>R{device.version}{release&&!same?' → R'+release.version:''}</b></div>}
          {step==='connect'&&<>
            <p>接上 USB 数据线，保持设备正常开机。先保存配置并断开配置工具。选择串口后，网页会读取型号和版本。</p>
            {!supported&&<p className="warn">当前环境无法使用 Web Serial。请在电脑上单独打开此网页。</p>}
            <button className="primary" disabled={busy||!supported||!release} onClick={()=>void run(connect)}>{busy?(release?'正在读取…':'检查版本…'):'连接 USB 设备'}</button>
            <p className="hint">{/Mac/.test(navigator.platform)?'Mac 上出现三个 LisM 串口时，更新页先选末尾为 1 的那项。改键位请回配置页选末尾为 6 的那项。':'请选择用于更新的 LisM 串口。'}连接本身不会写入固件。</p>
          </>}
          {step==='preview'&&device&&<>
            <p>{same?'无需更新。只有需要修复当前安装时才重新写入。':'网页已匹配这块板子的固件。请确认板子和版本，更新时保持供电。'}</p>
            {device.state!=='ready'&&<p className="warn">{stateText[device.state]} 更新前将自动复查。</p>}
            <label><input type="checkbox" checked={agree} onChange={e=>setAgree(e.target.checked)}/>{same?'确认仅连接这一块板子，并重新安装当前版本':'已保存配置，USB 只连接了这一块待更新的板子'}</label>
            <div className="actions"><button className="primary" disabled={!agree||busy} onClick={()=>void run(begin)}>{same?'重新安装':'开始更新'}</button><button disabled={busy} onClick={reset}>取消</button></div>
          </>}
          {step==='prepare'&&<p>正在校验文件、设备身份和解锁状态，随后会自动进入更新模式。请勿拔线。</p>}
          {step==='boot'&&<>
            <p>设备正在切换到 Bootloader。{busy?'正在查找已授权的刷写端口。':'请在 90 秒内选择这次新出现的 XIAO 或 LisM 串口。无需向磁盘复制文件。'}</p>
            {!busy&&<div className="actions"><button className="primary" onClick={()=>void run(async()=>send(await port(BOOT_FILTERS)))}>选择 Bootloader 串口</button><button onClick={reset}>停止并重新连接</button></div>}
          </>}
          {step==='write'&&<>
            <p>{progress?.phase==='write'?'传输中 · '+pct+'%':'正在准备应用分区，请稍候。'}</p><progress max="100" value={progress?.phase==='write'?pct:undefined}/>
            <p className="hint">请保持连接，不要关闭页面或让电脑休眠。</p>
          </>}
          {step==='verify'&&<>
            <p>固件已发出。{busy?'正在核对重启后的设备身份和构建号。':'还未确认结果。请选择原设备正常运行的更新串口，读取安装版本。'}</p>
            {!busy&&<div className="actions"><button className="primary" onClick={()=>void run(async()=>finish(await session.current!.verify(await port(APP_FILTERS))))}>重新核对版本</button><button onClick={reset}>返回</button></div>}
          </>}
          {step==='done'&&<><p>已从同一块设备读回目标版本和构建号。现在可以拔下数据线。</p><button className="primary" onClick={reset}>连接下一块设备</button></>}
          {step==='recover'&&<><p>请先查看下方的恢复步骤。如设备还在 Bootloader 模式，可手动复制同一角色的 UF2。</p><button onClick={()=>{reset();setFirst(true);}}>返回首次安装与恢复</button></>}
          {error&&<div className="warn" role="alert">{error}</div>}
        </section>
        <aside>
          <div className="label">可用版本 {release&&<span className="badge">✓ 签名已验证</span>}</div>
          <div className="version"><b>{release?'R'+release.version:'—'}</b><span>{release?.date}</span></div>
          <p>{release?.notes??(busy?'正在检查发布清单…':'未取得有效的发布清单。')}</p>
          {step==='connect'&&<button className="refresh" disabled={busy} onClick={()=>void check()}>重新检查更新</button>}
        </aside>
      </div>
      {(step==='connect'||step==='recover')&&<details open={first} onToggle={e=>setFirst(e.currentTarget.open)}>
        <summary>首次安装与恢复 <span>R8 及更早版本需要先手动更新一次</span></summary>
        <p>先备份配置，认准板子后再下载。双击板上的 Reset，将对应 UF2 复制到弹出的磁盘。设备重启后，选择上方的「连接 USB 设备」核对版本。以后可直接在这里更新。</p>
        <p>Home 支持外接摇杆，Work 不连接摇杆。两者的主板相同，首次手动安装时需要自行区分。不要刷 settings_reset。</p>
        {step==='recover'?<button onClick={()=>{reset();setFirst(true);}}>返回下载列表</button>:<div className="downloads">{ROLES.map(r=><button key={r} disabled={!release||busy} onClick={()=>void run(()=>download(r))}>{names[r]} <span>↓ UF2</span></button>)}</div>}
      </details>}
      <details><summary>如何解锁，或处理更新中断？</summary>
        <p>如果显示需要解锁，接收器和独立右手请按住右手最右下角的 Device／Esc，点按右手第四排最左键 Backspace／Mark，再松开所有按键。更新接收器时，键盘用电池供电并保持连接。</p>
        <p>若还没开始写入，取消选择后可重新选择端口。若已进入 Bootloader 且不再更新，短按 Reset 返回。写入中若断电或验证失败，先检查正常启动后的版本，无法启动时双击 Reset，按首次安装步骤恢复同角色 UF2。</p>
      </details>
      <footer>USB 更新 · 仅限此套 LisM 定制固件<a href="./NOTICE.txt" target="_blank" rel="noreferrer">开源许可 ↗</a></footer>
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<Update/>);
