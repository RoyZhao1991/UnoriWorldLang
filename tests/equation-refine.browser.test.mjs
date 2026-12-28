import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {invert} from '../src/equation-invert.mjs';
import {cases} from './equation-refine-cases.mjs';

test('adaptive GPU retries keep the original candidate failure and certify all disjoint windows together',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-window-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const {id,source,target,domain,expected} of cases.filter(c=>c.expected>0)){
    const path=join(dir,id+'.wl');
    writeFileSync(path,source);
    const out=await invert(path,['--equation','f','--domain',JSON.stringify(domain),'--targets',JSON.stringify([target]),'--verify']);
    const [row]=out.results;
    t.diagnostic(JSON.stringify({id,out}));
    assert.equal(out.device.isFallbackAdapter,false);
    assert.equal(out.status,'verified',id);
    assert.deepEqual(out.domain,domain);
    assert.equal(row.verification.isolated,expected);
    assert.equal(row.roots.length,expected);
    if(row.refinement){
      assert.equal(row.refinement.accepted,true);
      assert.equal(row.original.verification.ok,false);
      assert.deepEqual(row.roots,row.refinement.runs.flatMap(r=>r.roots));
      assert.ok(row.refinement.runs.every(r=>!r.device.isFallbackAdapter&&!r.overflow));
    }
  }
});
