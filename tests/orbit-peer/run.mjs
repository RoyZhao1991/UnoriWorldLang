import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runQuality,quality,folder} from './quality.mjs';
const previous=process.argv.includes('--initial');
const options=previous?{emptyDepth:false}:{};
const [mode='audit',dir=folder+(previous?'/initial':''),...sizes]=process.argv.slice(2).filter(x=>x!=='--initial');
assert.ok(['verify','audit','measure'].includes(mode));
if(mode!=='audit')mkdirSync(dir,{recursive:true});
for(const w of sizes.length?sizes.map(Number):[1920,3840]){
  assert.ok([320,1920,3840].includes(w));
  const modules=process.env.WL_PEER_MODULES;
  if(mode==='verify'){
    console.log(await runQuality(w,dir,modules,options));
  }else{
    const gate=quality(w,dir,options);
    console.log(gate.summary);
    const {timings}=await import('./timings.mjs');
    console.log(JSON.stringify(await timings(mode,w,dir,gate,modules,options)));
  }
}
