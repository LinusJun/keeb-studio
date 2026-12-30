// Use after a complete build_local.py run. Signs only a matching, complete set
// of BLE application UF2s. The reset image has no release role.
import {readFileSync, mkdirSync, writeFileSync, statSync, renameSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyOTA} from '../src/update/ota.ts';
import {crc32} from 'node:zlib';
import {sign,createHash} from 'node:crypto';
import {ROLES, PRODUCT, TARGET, COMPAT, validateManifest, signedRelease, verifyImage} from '../src/update/release.ts';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const fw=resolve(process.argv[2]||join(root,'../lism-ble-studio-candidate'));
const dest=resolve(process.argv[3]||join(root,'dist/update/firmware'));
const read=(...p)=>readFileSync(join(fw,...p));
const json=(...p)=>JSON.parse(read(...p).toString());
const meta=json('verification','keymap-and-provenance.json');
assert.ok(meta.passed && meta.bindings===464 && meta.combos===23);
const version=Number(read('source','studio_release.txt').toString().trim());
const build=meta.source_sha256.slice(0,16);
const release={format:1,product:PRODUCT,board:TARGET,compat:COMPAT,version,build,
  date:process.env.LISM_RELEASE_DATE||new Date().toISOString().slice(0,10),
  notes:process.env.LISM_RELEASE_NOTES||'启用 USB 网页更新。沿用 BLE 模式、八层键位、独立 X/Y 倍率和已有 Studio 配置格式。',files:[]};
const images=new Map();
for(const role of ROLES){
  const m=json('artifacts',role+'-build.json');
  const data=read('artifacts',m.file);
  assert.equal(m.target,role);assert.equal(m.source_sha256,meta.source_sha256);
  assert.equal(m.sha256,createHash('sha256').update(data).digest('hex'));
  assert.equal(m.size,data.length);
  assert.equal(meta.images.find(e=>e.target===role).sha256,m.sha256);
  assert.ok(!/reset/i.test(m.file) && m.uf2_bounds?.min_address==='0x27000' && !m.uf2_bounds.studio_storage_written);
  const cfg=read('artifacts',role+'.config').toString();
  assert.ok(!cfg.includes('CONFIG_ZMK_SETTINGS_RESET_ON_START=y') && cfg.includes('CONFIG_ZMK_SPLIT_BLE=y'));
  const file=role+'-r'+version+'-'+build+'.uf2';
  release.files.push({role,file,size:m.size,sha256:m.sha256});
  images.set(role,new Uint8Array(data));
}
validateManifest(release);
for(const role of ROLES)await verifyImage(images.get(role),release,role);
const key=process.env.LISM_SIGNING_KEY||join(root,'.android-build/signing/lism-web-update.pem');
assert.equal(statSync(key).mode&0o077,0,'发布密钥只能由当前用户读取');
const signature=sign('sha256',Buffer.from(JSON.stringify(release)),{key:readFileSync(key),dsaEncoding:'ieee-p1363'}).toString('base64');
const output=JSON.stringify({release,signature},null,2)+'\n';
await signedRelease(output);
mkdirSync(dest,{recursive:true});
const catalog=join(dest,'firmware.json');
try {
  const prev=await signedRelease(readFileSync(catalog,'utf8'));
  assert.ok(version>prev.version || (version===prev.version && build===prev.build && JSON.stringify(prev.files)===JSON.stringify(release.files)),'版本号重复或降级，请递增 studio_release.txt');
} catch(e){if(e.code!=='ENOENT')throw e;}
const ota=join(dirname(dest),'ota');
mkdirSync(ota,{recursive:true});
for(const f of release.files){
  const {start,data}=await verifyImage(images.get(f.role),release,f.role);
  const h=Buffer.alloc(64);
  h.write('LISMOTA1');h[8]=ROLES.indexOf(f.role)+1;h[9]=version;h[10]=COMPAT;
  h.writeUInt32LE(start,12);h.writeUInt32LE(data.length,16);h.writeUInt32LE(crc32(data),20);
  createHash('sha256').update(data).digest().copy(h,24);
  Buffer.from(build,'hex').copy(h,56);
  const sig=sign('sha256',h,{key:readFileSync(key),dsaEncoding:'ieee-p1363'});
  const packet=Buffer.concat([h,sig,data]);
  await verifyOTA(packet,f.role);
  writeFileSync(join(ota,f.file.replace('.uf2','.lismota')),packet);
  writeFileSync(join(dest,f.file),images.get(f.role));
}
writeFileSync(catalog+'.tmp',output);renameSync(catalog+'.tmp',catalog);
console.log('Verified and signed',version,build,ROLES.join(', '));
