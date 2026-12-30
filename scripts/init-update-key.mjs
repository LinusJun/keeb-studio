// Local release signing only. Never include the private key in the web distribution.
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {generateKeyPairSync} from 'node:crypto';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const dir = '.android-build/signing';
const key = dir + '/lism-web-update.pem', pin='src/update/issuer.ts';
if(existsSync(key) || existsSync(pin)) throw Error('签名密钥或公钥已存在。请继续沿用对应的原密钥。');
mkdirSync(dir,{recursive:true,mode:0o700});
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
writeFileSync(key,pair.privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'});
writeFileSync(pin,'// Public release verification key. Key material for signing is never bundled.\nexport const ISSUER = '+JSON.stringify(pair.publicKey.export({format:'jwk'}))+';\n',{flag:'wx'});
