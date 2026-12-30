// Exact parsed text literals only. Never replace substrings or protocol IDs.
import ts from 'typescript';
import fs from 'node:fs';
const root=new URL('../',import.meta.url), dir=new URL('keebline/packages/zmk/',root);
const dict=JSON.parse(fs.readFileSync(new URL('core-zh.json',import.meta.url),'utf8'));
let changed=0;
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.mjs'))){
  const path=new URL(f,dir),text=fs.readFileSync(path,'utf8');
  const source=ts.createSourceFile(f,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),edits=[];
  function walk(n){
    if((ts.isStringLiteral(n)||ts.isTemplateLiteralToken(n))&&/[ぁ-ゟ゠-ヿ]/.test(n.text)){
      const zh=dict[n.text];if(!zh)throw Error(`Missing exact translation: ${f}: ${n.text}`);
      let replacement;
      if(ts.isStringLiteral(n))replacement=JSON.stringify(zh);
      else {const raw=text.slice(n.getStart(source),n.end), suffix=raw.endsWith('${')?'${':'`';
        replacement=raw[0]+zh.replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${')+suffix;}
      edits.push([n.getStart(source),n.end,replacement]);
    }
    ts.forEachChild(n,walk);
  }
  walk(source);let out=text;
  for(const [a,b,s] of edits.sort((a,b)=>b[0]-a[0]))out=out.slice(0,a)+s+out.slice(b);
  if(out!==text){fs.writeFileSync(path,out);changed++;}
}
console.log(`Localized ${changed} client files using exact text tokens`);
