import assert from 'node:assert/strict';
import {workloads} from './workloads.mjs';
import {pair,info} from './pair.mjs';
import {same,sha} from '../harness.mjs';
const all=[];
for(const item of workloads()){
  if(!/^(electric|heat)-[345]$/.test(item.label))continue;
  const duo=pair(item.program);
  for(const mode of item.modes){
    for(const p of duo){p.state.set(p.initial);p.write(mode);}
    for(let i=0;i<45000;i++){
      for(const p of duo){p.w.X.tick();assert.equal(p.status(),0);}
      if(i<1024||i%257===0)same(duo);
    }
    same(duo);
    all.push({label:item.label,mode,plans:duo.map(info),stateSha:sha(duo[0].state)});
    console.error(item.label,mode,'ok');
  }
}
console.log(JSON.stringify(all));
