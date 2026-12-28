import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pairedTiming} from '../paired-timing.mjs';
import {stage,archive} from './stage.mjs';

const [mode='--audit',dir=archive]=process.argv.slice(2);
assert.ok(mode==='--run'||mode==='--audit');
await stage(async(edition,patch)=>{
  const w=320,names=['original','trial'],pages={},compileMs={},info={patch};
  for(const id of names){
    const b=edition(id);
    pages[id]=b.page;compileMs[id]=b.compileMs;info[id]=b.info;
  }
  assert.equal(info.original.source,info.trial.source);
  const {measure,check}=pairedTiming({names,pages,compileMs,info,keys:[],faces:40,
    resources(id,s,base){for(const k of ['host','gpu','patches'])assert.equal(s[k],base[k]);},
    compare(d){assert.ok(d.changed>0);}
  });
  const file=join(dir,'cost.json');
  if(mode==='--run'){
    mkdirSync(dir,{recursive:true});
    writeFileSync(file,JSON.stringify(await measure(w))+'\n',{flag:'wx'});
  }
  const result=check(JSON.parse(readFileSync(file)),w);
  assert.ok(result.deltas.some(d=>d.hdr&&d.rgba));
  console.log(JSON.stringify({...result,matched:false,ratio:result.trial.fps/result.original.fps}));
});
