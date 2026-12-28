// Audit three separate comparison pairs. Timings may only be compared
// within a balanced pair. Rejoin untouched timing pages and instrumented
// observations via the emitted page, scene, state and full RGBA hashes.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';

const dir=join(ROOT,'evidence/msaa');
const load=f=>JSON.parse(readFileSync(join(dir,f+'.json')));
const audit=(test,...args)=>execFileSync(process.execPath,[join(ROOT,'tests',test+'.mjs'),'--audit',...args],{
  cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','inherit']
}).trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
const restored=new Set();
for(const target of ['--explicit','--flat']){
  audit('patch-stability',target);
  const rows=audit('patch-resume',target),file=target==='--flat'?'flat/restore':'restore';
  for(const trial of load(file).trials)for(const epoch of trial){
    assert.equal(epoch.variants.length,1);
    restored.add(epoch.variants[0].key);
  }
  assert.ok(rows.every(r=>r.state===rows[0].state&&r.changed===0));
}
assert.equal(restored.size,1);
const basic=audit('patch-samples'),flat=audit('patch-samples','--flat');
assert.deepEqual(basic.map(r=>r.incorrectFrames),[192,0,3,0]);
assert.ok(flat.every(r=>r.incorrectFrames===0&&r.drift===0));
const keys={baseline:load('../pick/courtyard').original,explicit:load('still').original,flat:load('flat/still').original};
assert.equal(new Set(Object.values(keys)).size,3);
for(const [dir,name] of [['','default'],['flat/','flat']]){
  const a=load(dir+'samples');
  assert.equal(a.header.explicit.original,keys.explicit);
  assert.equal(a.header[name].original,keys[name==='default'?'baseline':'flat']);
}

audit('coverage-release');
const seen=new Set();
for(const w of ['1920','3840']){
  const path='flat/hdr-'+w,hdr=load(path);
  const [report]=audit('coverage-hdr',w,join(dir,path+'.json'));
  assert.deepEqual(report.failures,[]);
  for(const [pair,variant] of [['cost-',[]],['flat/flat-',['--flat']],['repeat/flat-',['--flat']],['flat/original-',['--original']]]){
    const file=pair+w,d=load(file);
    const [r]=audit('coverage-cost',w,join(dir,file+'.json'),...variant);
    for(const run of d.runs)for(const b of run.batches){
      const trace=JSON.stringify(b.rows);
      assert.ok(!seen.has(trace),'duplicate timing trace across captures');
      seen.add(trace);
    }
    const names=Object.keys(d.shots);
    assert.deepEqual(d.header.pages,names.map(k=>keys[k]));
    assert.equal(d.header.wasm,hdr.header.explicit.wasm);
    if(variant.length)assert.equal(d.header.flatWasm,hdr.header.flat.wasm);
    assert.equal(d.header.source,hdr.header.source);
    for(const name of names){
      const ref=name==='baseline'?'explicit':name;
      for(const [i,{scene,rgba}] of d.shots[name].entries()){
        const check=hdr.frames[i][ref];
        for(const k of ['state','stats','time','adapter','browser'])assert.deepEqual(scene[k],check.scene[k]);
        if(name!=='baseline')assert.equal(rgba,check.hashes.rgba);
      }
    }
    const [a,b]=names.map(n=>r[n]);
    assert.deepEqual(r.rgbaMismatchTicks,names.includes('baseline')?[0,36,72,108,144]:[]);
    console.log(JSON.stringify({file,w,names,resources:r.gpuKnownBytes,ratio:b.fps/a.fps,displayDiff:r.rgbaMismatchTicks,
      p99:[a.latency.p99,b.latency.p99],fps:[a.fps,b.fps]}));
  }
}
