import {direct,texts} from './laws.mjs';
import {samples,min,nrm} from './cases.mjs';
import assert from 'node:assert/strict';
// A targeted arithmetic model of a rounded-to-zero span. This is an
// extra Wasm test, not a hardware assertion about WGSL behavior.
const flush='\nfn clipped(v:f32)->f32{if (bits(v)&0x7fffffff)<0x800000{return v*0.0}\n return v}\n';
const model=s=>s.replace('let d=min(a.hi,b.hi)-max(a.lo,b.lo)','let raw=min(a.hi,b.hi)-max(a.lo,b.lo)\n  let d=vec3(clipped(raw.x),clipped(raw.y),clipped(raw.z))').replace(/let ([xyz])=(min\([^\n]+)\n/g,'let $1=clipped($2)\n')+flush;
texts.baseFTZ=model(texts.old);
texts.nestedFTZ=model(texts.nested);
texts.reuseFTZ=model(texts.reuse);
texts.strictFTZ=texts.baseFTZ.replace('d.x<0.0||d.y<0.0||d.z<0.0',['x','y','z'].map(v=>'a.hi.'+v+'<b.lo.'+v+'||b.hi.'+v+'<a.lo.'+v).join('||'));
const apps=['old','baseFTZ','nestedFTZ','reuseFTZ','strictFTZ'].map(k=>direct(k));
let total=0,different=0,unsafe=0;
const observe=v=>apps.map(p=>p.run(v));
for(const v of samples()){
 const [a,b,c,d,e]=observe(v);total++;
 assert.deepEqual(b,c);assert.deepEqual(b,d);
 if(a[0]!==b[0]||a[2]!==b[2])different++;
 if(b[0]!==e[0]||b[2]!==e[2])unsafe++;
}
const pair=[-1,-1,-1,nrm,1,1,nrm+min,0,0,1,1,1],got=observe(pair);
assert.equal(got[0][0],0);assert.equal(got[1][0],3);assert.equal(got[4][0],0);
console.log(JSON.stringify({total,different,unsafe,pair,got}));
