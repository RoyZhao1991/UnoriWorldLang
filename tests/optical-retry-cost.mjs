import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pairedTiming} from './paired-timing.mjs';
import {trial,evidence} from './optical-retry.mjs';
import {buildOpticalProgram} from './optical-programs.mjs';

const [mode='--audit',dir=evidence,...which]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
await trial(async (solve,patch)=>{
  for(const work of which.length?which:['triptych','nacre']){
    const w=1920,fold=work==='triptych',file=join(dir,'retry-'+work+'.json');
    const a=buildOpticalProgram(work,'current'),b=solve(work,'current');
    assert.deepEqual(a.info.deps,b.info.deps);
    assert.notEqual(a.info.wasm,b.info.wasm);
    const {measure,check}=pairedTiming({
      names:['original','retry'],info:{patch,original:a.info,retry:b.info},keys:[],faces:fold?40:16,
      pages:{original:a.page,retry:b.page},compileMs:{original:a.compileMs,retry:b.compileMs},
      resources(id,s,base){
        for(const k of ['host','gpu','patches'])assert.equal(s[k],base[k]);
      },
      compare(d){assert.ok(fold&&d.changed>0);}
    });
    const data=mode==='--run'?await measure(w):JSON.parse(readFileSync(file));
    if(mode==='--run')writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
    const t=check(data,w);
    assert.equal(t.deltas.every(f=>!!f.hdr&&!!f.rgba),fold);
    const ref=JSON.parse(readFileSync(join(evidence,work+'-inline-1920.json')));
    assert.deepEqual(a.info,ref.info.current);
    assert.deepEqual(data.shots.map(f=>f.original),ref.shots.map(f=>f.current));
    console.log(JSON.stringify({work,same:!fold,...t,ratio:t.retry.fps/t.original.fps}));
  }
});
