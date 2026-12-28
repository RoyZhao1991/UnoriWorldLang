import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {build} from './build.mjs';
import {header,quality} from './session.mjs';
import {audit} from './audit.mjs';
import {measure,report} from './timing.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/triptych-peers'),...widths]=process.argv.slice(2);
assert.ok(['--audit','--probe','--measure','--verify'].includes(mode));
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const path=join(dir,'quality-'+w+'.json');
  let data;
  if(mode==='--probe'){
    mkdirSync(dir,{recursive:true});
    assert.ok(!existsSync(path),'Use fresh directory');
    const fixture=build(w,process.env.WL_PEER_TICKS?.split(',').map(Number));
    data=await quality(fixture);
    writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  }else data=JSON.parse(readFileSync(path));
  const b=build(w,data.header.ticks);
  assert.deepEqual(data.header,header(b));
  console.log(JSON.stringify(audit(data,b)));
  if(mode==='--measure'||mode==='--audit'){
    const file=join(dir,'timing-'+w+'.json');
    if(mode==='--measure')assert.ok(!existsSync(file),'Use a fresh timing destination');
    const timing=mode==='--measure'?await measure(b,data):JSON.parse(readFileSync(file));
    console.log(JSON.stringify(report(b,data,timing)));
    if(mode==='--measure')writeFileSync(file,JSON.stringify(timing)+'\n',{flag:'wx'});
  }
}
