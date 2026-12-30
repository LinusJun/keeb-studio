/** Stage the frozen, signed R29 artifacts AFTER Vite, without a signing key. */
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {signedRelease,verifyImage} from '../src/update/release.ts';
import {verifyOTA} from '../src/update/ota.ts';
import {CLIENT_RELEASE} from '../src/lib/client-release.ts';
const root=resolve(import.meta.dirname,'../dist/update');
const from=resolve(process.argv[2] || join(import.meta.dirname,'../../signed-update'));
const manifest=await readFile(join(from,'firmware/firmware.json'));
const r=await signedRelease(manifest.toString());
assert.equal(r.version,CLIENT_RELEASE);
assert.deepEqual(r.files.map(f=>f.role).sort(),['circlepad','home','joystick','left','right','work']);
assert.equal(r.build,'c84fb6ef05e24ce5');
const files=new Map();
for(const f of r.files){
  const a='firmware/'+f.file,b='ota/'+f.file.replace('.uf2','.lismota');
  const uf2=await readFile(join(from,a)),packet=await readFile(join(from,b));
  const image=await verifyImage(new Uint8Array(uf2),r,f.role),ota=await verifyOTA(packet,f.role);
  assert.equal(ota.version,r.version);assert.equal(ota.build,r.build);
  assert.deepEqual(ota.data,image.data);
  files.set(a,uf2);files.set(b,packet);
}
files.set('firmware/firmware.json',manifest);
await readFile(join(root,'index.html'));
for(const sub of ['firmware','ota']){
  await mkdir(join(root,sub),{recursive:true});
  for(const f of await readdir(join(root,sub)))assert.ok(files.has(sub+'/'+f),'Unexpected file in '+sub+': '+f);
}
for(const [key,v] of files)await writeFile(join(root,key),v);
console.log('Verified signed R'+r.version,r.build,r.files.map(f=>f.role),files.size,'files.');
