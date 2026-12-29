// Usage: node tests/optimization-24h/compiler/contexts-audit.mjs [directory]
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../../util.mjs';
const folder=process.argv.slice(2).find(k=>!k.startsWith('--'))??join(ROOT,'evidence/optimization-24h/compiler/contexts');
const file=k=>JSON.parse(gunzipSync(readFileSync(join(folder,'context-'+k+'.json.gz'))));
const {utc,node,rounds,results}=file('time');
assert.ok(rounds>=2&&rounds%2===0&&results.length===6);
const n=x=>+x.toFixed(3);
function stats(xs){
  const a=xs.slice().sort((x,y)=>x-y),at=p=>a[Math.ceil(p*a.length)-1];
  return [(at(.5)+a[a.length>>1])/2,at(.95),at(.99)].map(n);
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const total=t=>t.editMs+sum(t.times);
console.log(utc,node,rounds,'pairs per program, milliseconds, median/P95/P99');
for(const {dir,source,pairs,edit,symbols} of results){
  assert.equal(pairs.length,rounds);
  if(process.argv.includes('--sources')){
    const bytes=readFileSync(join(ROOT,'examples',dir,'main.wl'));
    assert.equal(source,createHash('sha256').update(bytes).digest('hex'));
    assert.equal(bytes.toString().split(edit[0]).length,2);
  }
  const seen=new Map();
  for(const [r,p]of pairs.entries()){
    assert.equal(p.length,2);
    for(const [i,t] of p.entries()){
      assert.deepEqual(t.hits,[false,!!i,!!i,!!i]);
      assert.equal(t.times.length,4);
      assert.equal(t.digests.length,4);
      assert.ok([t.editMs,...t.times].every(v=>Number.isFinite(v)&&v>0));
      for(const [k,hash]of t.digests.entries()){
        assert.match(hash,/^[a-f0-9]{64}$/);
        const key=symbols[(r+k)%symbols.length]+':'+(r%2);
        if(seen.has(key))assert.equal(hash,seen.get(key));
        seen.set(key,hash);
      }
    }
    assert.deepEqual(p[0].digests,p[1].digests);
  }
  assert.equal(seen.size,8);
  const describe=f=>[0,1].map(id=>stats(pairs.map(p=>f(p[id]))).join('/')).join(' → ');
  console.log(dir,pairs.filter(p=>total(p[1])<total(p[0])).length,'wins.',
    'edit',describe(t=>t.editMs),'first',describe(t=>t.times[0]),
    'follow',describe(t=>sum(t.times.slice(1))),'all',describe(total));
}
if(!process.argv.includes('--memory'))process.exit(0);
const mem=file('memory');
assert.equal(mem.results.length,8);
console.log(mem.utc,mem.node,'approx. KiB per session (post-GC heapUsed + arrayBuffers delta)');
for(const [a,b]of mem.results){
  assert.ok(!a.contextCache&&b.contextCache&&a.name===b.name&&a.chars===b.chars);
  assert.equal(a.readCount,b.readCount);
  assert.equal(a.units,b.units);
  assert.equal(a.hit,false);
  assert.equal(b.hit,b.readCount<=128&&b.units<=2_000_000);
  const size=v=>v.heapUsed+v.arrayBuffers;
  const change=k=>[a,b].map(s=>Math.round((size(s[k])-size(s.before))/s.sessions/1024));
  console.log(a.name,a.chars,'first',change('first'),'repeat',change('repeat'),
    'held',change('held'),'ordinary check',change('cleared'));
}
