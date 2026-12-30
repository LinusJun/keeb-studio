import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {bowOf,tune} from '../src/lib/ball-tune.ts';
import fixture from '../test/fixtures/ball-19mm-hood-v2.json' with {type:'json'};
let first;
for(const name of ['home','work','right']){
  const raw=JSON.parse(readFileSync(process.argv[2]+'/linked-'+name+'.json'));
  const {v,h}=raw;
  const r=tune(v.samples,h.samples);
  const before=bowOf(fixture.v,'v'), after=bowOf(v.output,'v');
  console.log(name,'captured samples',v.samples.length,h.samples.length,'recommendation',r.turn,r.strength,'vertical bow (percent) from',before.toFixed(3),'to',after.toFixed(3));
  assert.equal(r.turn,3);assert.equal(r.strength,60);
  assert.ok(after<5&&before>7);
  if(first)assert.deepEqual(raw,first);
  first=raw;
}
console.log('PASS identical motions from 3 separate ELFs and equivalent recommendations from sampled rolls');
