// Compare a pair of verified audit reports against the bundled exact sequences.
// Run the build-dependent audits first. No browser is started by this step.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const source=new URL('./evidence/',import.meta.url);
const read=path=>JSON.parse(readFileSync(new URL(path,source)));
const names=['baseline','candidate'];
const tables=process.argv.slice(2).map(p=>JSON.parse(readFileSync(p)));
assert.equal(tables.length,2,'compare.mjs baseline-audit.json candidate-audit.json');
const median=l=>{const a=l.slice().sort((x,y)=>x-y);return (a[(l.length>>1)-1]+a[l.length>>1])/2;};
const format=n=>Number(n.toFixed(4));
for(const w of [1920,3840]){
 const sequence=names.map(name=>read(name+'/full-a/sequence-'+w+'.json'));
 for(const k of ['source','shader','wasm','babylon'])assert.equal(sequence[0].info[k],sequence[1].info[k]);
 assert.deepEqual(sequence[0].keys,sequence[1].keys);
 const ref=sequence[0].world;
 const hash=createHash('sha256').update(JSON.stringify(ref.frames)).digest('hex');
 assert.equal(ref.frames.length,112);
 for(const record of sequence)for(const id of ['world','babylon']){
  assert.deepEqual(record[id].device,ref.device);
  assert.deepEqual(record[id].frames,ref.frames);
 }
 console.log(w,hash,new Set(ref.frames.map(f=>f.hdr)).size,'unique HDR');
 for(const dir of ['timing-a','timing-b']){
  const results=tables.map(t=>t.find(e=>e.w===w&&e.dir.split('/').at(-1)===dir));
  for(const [i,t] of results.entries()){
   assert.equal(t.hash,hash);
   const file=read(names[i]+'/'+dir+'/quality-'+w+'.json');
   const times=read(names[i]+'/'+dir+'/times-'+w+'.json');
   assert.equal(t.resources.world.geometryPasses,i?1:2);
   assert.equal(t.resources.babylon.geometryPasses,1);
   console.log(dir, names[i],times.utc,format(t.comparison.ratio),'W/B, offline compile ms',format(t.compileMs));
   for(const id of ['world','babylon']){
    const c=t.comparison[id],l=c.latency;
    assert.equal(file[id].samples,4);
    assert.equal(file[id].resolve.passes,id==='world'?17:18);
    assert.equal(file[id].bytes.liveBytes,c.active);
    console.log(id,[c.fps,l.median,l.p95,l.p99,median(c.boot),c.submit.median,...c.rounds].map(format).join(' '),c.active);
   }
  }
 }
}
