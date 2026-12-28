// Alternate both WorldLang builds after each has independently passed
// the same native-resolution comparison against the Babylon port.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {makePages,keys,ready} from './build.mjs';
import {quality,folder} from './quality.mjs';
import {digest} from '../scatter-beam.mjs';
import {timed,analyze,schedule} from './timings.mjs';
import {session} from './host.mjs';
const [mode='audit',dir=folder]=process.argv.slice(2);
assert.ok(mode==='audit'||mode==='measure');
const before={emptyDepth:false};
for(const w of [1920,3840]){
  const a=quality(w,join(dir,'initial'),before);
  const b=quality(w,dir);
  assert.deepEqual(a.summary.framesDigest,b.summary.framesDigest);
  assert.deepEqual(a.data.world.device,b.data.world.device);
  const old=makePages(w,false,before),cur=makePages(w);
  assert.equal(old.info.source,cur.info.source);
  const pages={world:cur.pages.world,initial:old.pages.world};
  const header={w,source:old.info.source,initial:old.info.world,world:cur.info.world,
    probe:digest(timed.toString()),quality:b.summary.framesDigest,keys};
  const file=join(dir,'internal-'+w+'.json');
  const order=schedule.map(id=>id==='world'?'world':'initial');
  if(mode==='measure'){
    assert.ok(!existsSync(file));
    const data={header,utc:new Date().toISOString(),runs:[]};
    for(const offset of [0,4])await session(w,pages,async open=>{
      for(let i=offset;i<offset+4;i++){
        const id=order[i];
        await open(id,async(p,start)=>{
          const setup=await ready('world',p,w,start);
          const samples=await p.ev('('+timed+')('+JSON.stringify(keys)+','+((i+(i>>2))%2)+')',120000);
          data.runs.push({id,...setup,samples});
        });
      }
    },process.env.WL_PEER_MODULES);
    writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  const gate={data:{world:b.data.world,initial:a.data.world}};
  console.log(JSON.stringify(analyze(data,gate,header,'initial')));
}
