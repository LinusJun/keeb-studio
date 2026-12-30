// Publish a verified build into a LOCAL static directory. No Git, network,
// signing credentials, user data or reset firmware are needed by this step.
import {fileURLToPath} from 'node:url';
import {mkdir,readFile,writeFile,rename,readdir} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {verifyOTA} from '../src/update/ota.ts';
import {signedRelease,verifyImage} from '../src/update/release.ts';
const build=resolve(dirname(fileURLToPath(import.meta.url)),'../dist/update');
if(!process.argv[2])throw Error('请指定本地更新页根目录');
const out=resolve(process.argv[2]);
if(build===out)throw Error('请使用独立的发布目录');
const catalog='firmware/firmware.json';
const manifest=await readFile(join(build,catalog));
const release=await signedRelease(manifest.toString());
let previous;
try{previous=await signedRelease(await readFile(join(out,catalog),'utf8'));}
catch(e){if(e.code!=='ENOENT')throw e;}
if(previous){
  assert.ok(previous.version<release.version ||
    previous.version===release.version && previous.build===release.build &&
    JSON.stringify(previous.files)===JSON.stringify(release.files),'发布目标已有同号不同构建或更新的固件。');
}
const copies=new Map();
for(const f of release.files){
  const path='firmware/'+f.file;
  const bytes=new Uint8Array(await readFile(join(build,path)));
  const app=await verifyImage(bytes,release,f.role);
  const otaPath='ota/'+f.file.replace('.uf2','.lismota');
  const packet=await readFile(join(build,otaPath));
  const ota=await verifyOTA(packet,f.role);
  assert.equal(ota.version,release.version);assert.equal(ota.build,release.build);
  assert.deepEqual(ota.data,app.data);
  copies.set(otaPath,packet);
  copies.set(path,bytes);
}
const html=await readFile(join(build,'index.html'),'utf8');
const resources=Array.from(html.matchAll(/(?:href|src)="\.\/(assets\/[A-Za-z0-9_-]+\.(?:js|css))"/g),m=>m[1]);
assert.ok(resources.some(p=>p.endsWith('.js'))&&resources.some(p=>p.endsWith('.css')));
for(const file of [...resources,'NOTICE.txt'])copies.set(file,await readFile(join(build,file)));
if(!previous){
  let files=[];try{files=await readdir(out);}catch(e){if(e.code!=='ENOENT')throw e;}
  assert.ok(files.length===0,'不能覆盖没有签名清单的现有目录');
}
copies.set('index.html',html);
// Existing tabs can finish using old fingerprinted files. Switch the signed
// catalog in a single rename, after all new files are present.
copies.set(catalog,manifest);
for(const [file,bytes] of copies){
  const target=join(out,file),tmp=target+'.'+randomUUID()+'.tmp';
  await mkdir(dirname(target),{recursive:true});
  await writeFile(tmp,bytes,{flag:'wx'});await rename(tmp,target);
}
console.log('本地更新目录已校验并发布 R'+release.version, release.build, out);
