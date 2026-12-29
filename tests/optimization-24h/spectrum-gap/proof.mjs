import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {stats,analyze} from './analysis.mjs';
const read=p=>JSON.parse(readFileSync(p));
function records(root,folder){
  const dir=join(root,'data',folder);
  return readdirSync(dir).filter(f=>/^\d+-.+\.json$/.test(f)).toSorted().map(f=>read(join(dir,f)));
}
function gaps(row){
  const {step,stamps,samples,header:{cfg}}=row;
  const a=[];
  for(let i=1;i<samples.length;i++){
    if(cfg.batch&&i%cfg.batch===0)continue;
    a.push((stamps[samples[i].query]-stamps[samples[i-1].query+step-1])/1000);
  }
  const s=stats(a);
  return [s.n,s.median,a.filter(v=>v<0).length,a.filter(v=>v===0).length];
}
const out=[];
for(const w of [1920,3840]){
  const old=records('.',w===1920?'recheck-1920':'sides-3840');
  for(const r of old){
    const {mode,key,block}=r.header;
    const analysis=analyze(r,r.header.cfg);
    assert.equal(analysis.calibration?.invalidEnds??0,0);
    if(mode==='batch')out.push([w,'canvas',block,key,...gaps(r)]);
    if(mode==='bracket')console.log('drift-us',w,block,key,...['issueDrift','callbackDrift'].map(k=>Math.round(analysis.calibration[k])));
  }
  for(const folder of ['pose','writes']){
    const all=records(folder,'output-'+w);
    assert.equal(all.length,12);
    for(const mode of ['calls','batch','paired'])for(const block of [0,1]){
      const pair=all.filter(r=>r.header.mode===mode&&r.header.block===block);
      assert.equal(pair.length,2);
      const [a,b]=['ref','test'].map(k=>pair.find(r=>r.header.key===k));
      assert.deepEqual(a.states,b.states);
      assert.deepEqual(a.device,b.device);
      assert.equal(a.output.alphaMode,'opaque');assert.deepEqual(a.output,b.output);
      for(const r of pair){
        assert.ok(r.samples.every(s=>s.submitCount===1&&s.passes===5));
        assert.equal(analyze(r,r.header.cfg).calibration.invalidEnds,0);
      }
      if(mode==='calls'){
        for(const [i,x]of a.samples.entries()){
          const y=b.samples[i];
          assert.deepEqual(x.copies,[[448,0,64,0,64]]);
          if(folder==='pose'){
            assert.equal(y.copies,undefined);assert.equal(y.writes,x.writes);assert.equal(x.bytes,y.bytes);
          }else{
            assert.deepEqual(x.copies,y.copies);
            assert.equal(x.writes,3);assert.equal(y.writes,2);assert.equal(x.bytes-y.bytes,448);
          }
        }
      }else for(const r of [a,b])out.push([w,folder+'-'+mode,block,r.header.key,...gaps(r)]);
    }
  }
}
console.log('width experiment block key n medianOverlapUs negative zero');
for(const row of out)console.log(...row);
