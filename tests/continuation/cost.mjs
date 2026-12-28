import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {archive,editions} from './editions.mjs';
import {pairedTiming} from '../paired-timing.mjs';

const [mode='--audit',dir=archive,...jobs]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
for(const before of jobs.length?jobs:['original','full']){
  assert.ok(['original','full'].includes(before));
  const names=[before,'guided'],w=320;
  await editions(names,async inputs=>{
    const {measure,check}=pairedTiming({names,...inputs,keys:[],faces:40,
      resources(id,s,base){
        for(const k of ['gpu','host','patches'])assert.equal(s[k],base[k]);
      },
      compare(d){assert.ok(before==='original'&&d.changed>0);}
    });
    const file=join(dir,before+'-cost.json');
    if(mode==='--run'){
      mkdirSync(dir,{recursive:true});
      writeFileSync(file,JSON.stringify(await measure(w))+'\n',{flag:'wx'});
    }
    const result=check(JSON.parse(readFileSync(file)),w);
    const matched=result.deltas.every(d=>!d.hdr&&!d.rgba);
    assert.equal(matched,before==='full');
    console.log(JSON.stringify({matched,ratio:result.guided.fps/result[before].fps,...result}));
  });
}
