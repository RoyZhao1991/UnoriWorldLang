// Negative controls run offline against throwaway copies. They never invoke
// the browser, touch the reference archive, or rewrite the recorded samples.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const archive=fileURLToPath(new URL('../../evidence/orbit-optimization/',import.meta.url));
test('offline audit accepts intact evidence and rejects changed quality and timing records',async t=>{
  const dir=mkdtempSync(join(root,'.copies-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  cpSync(archive,dir,{recursive:true});
  function audit(){
    const r=spawnSync(process.execPath,[join(root,'run.mjs'),'--audit',dir],{
      encoding:'utf8',timeout:30000,maxBuffer:4194304
    });
    assert.ifError(r.error);
    assert.equal(r.signal,null);
    return r;
  }
  const original=audit();
  assert.equal(original.status,0,original.stderr);
  assert.equal(original.stdout.trim().split('\n').length,4);
  const a='quality-1920',b='quality-3840',c='babylon-times-1920',d='three-repeat-3840';
  for(const [name,stem,change] of [
    ['linear HDR',a,q=>q.runs.babylon.frames[71].hdr='0'.repeat(64)],
    ['display',b,q=>q.runs.world.frames[110].rgba='0'.repeat(64)],
    ['4x samples',b,q=>q.runs.three.passes[0].targets[0][0][3]=1],
    ['draw count',a,q=>q.runs.world.passes[1].draws[0][1]++],
    ['input sequence',c,r=>r.header.keys[1]=''],
    ['motion solution',c,r=>r.runs[0].samples[0].rows[0][2][6]++],
    ['quality binding',d,r=>r.header.quality='0'.repeat(64)],
    ['missing batch',d,r=>r.runs[1].samples.find(s=>s.n===8).rows.pop()],
    ['negative latency',d,r=>r.runs[7].samples[1].rows[0][1]=-1],
  ]){
    await t.test(name,()=>{
      const path=join(dir,stem+'.json'),raw=readFileSync(path);
      const data=JSON.parse(raw);
      change(data);
      writeFileSync(path,JSON.stringify(data));
      try{
        const result=audit();
        assert.equal(result.status,1,result.stderr);
        assert.match(result.stderr,/AssertionError/);
      }finally{writeFileSync(path,raw);}
    });
  }
});
