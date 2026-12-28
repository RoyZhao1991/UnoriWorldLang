// Previous versus current inside the transition changes the integration
// work. Those timings quantify cost, never a speedup claim.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {focus,originalDisk} from './focus.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {pairedTiming} from './paired-timing.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/solar-chart'),...jobs]=process.argv.slice(2);
assert.ok(['--audit','--run'].includes(mode));
const tasks={
  stable:['previous','disk'],transition:['previous','edge'],equivalent:['general','edge'],
  slab:['previous','edge',true],glass:['general','edge',true],
  storage:['storage','edge'],sheet:['storage','edge',true]
};
for(const task of jobs.length?jobs:Object.keys(tasks)){
  const [before,scene,glass]=tasks[task],names=[before,'current'],w=320;
  const fixed=scene==='disk',same=fixed||before!=='previous';
  const entry=join(ROOT,'acceptance/07/mirror-'+scene+'.wl'),input=readFileSync(entry,'utf8');
  // Change initial states only. Keep the same plate and moving stop active
  // throughout the timing interval and in the five independent captures.
  const source=glass?input.replace('glass:bool=false','glass:bool=true')
    .replace('follow:bool=false','follow:bool=true'):input;
  const keys=fixed?['KeyD','KeyF','KeyV','KeyS']:['Digit9','Digit2','KeyI','Digit1'];
  const faces=fixed?16:glass?18:6,pages={},info={keys,faces},compileMs={};
  for(const name of names){
    const prev=name==='previous',general=name==='general';
    const start=performance.now();
    const c=focus(source,{entry,general,lowering:prev?originalDisk:general?{analytic:true}:undefined});
    compileMs[name]=performance.now()-start;
    const f=c.report.rayPlan.features;
    assert.ok(c.proof.ok&&!c.meta.universe.adaptive&&f.solarCaustics);
    assert.equal(f.solarDiskSamples,16);
    assert.equal(f.solarDiskMaxSamples,prev?undefined:32);
    assert.equal(f.pairedProbes,!general);
    assert.equal(c.meta.cinema.raySunPaths??1,fixed?9:1);
    const page=pages[name]=webPage(c,undefined,{fixedSolarFrame:!general,uniformRayNodes:name!=='storage'});
    info[name]={source:digest(source),wasm:digest(c.wasm),page:digest(page),
      bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)};
  }
  const {measure,check}=pairedTiming({names,pages,info,compileMs,keys,faces,
    resources(id,s,base){
      assert.equal(s.gpu,base.gpu);assert.equal(s.host,base.host);assert.equal(s.patches,null);
    },
    compare(d,k){assert.ok(!same&&d.changed>0,JSON.stringify({task,k,d}));}
  });
  const path=join(dir,task+'.json');
  const data=mode==='--run'?await measure(w):JSON.parse(readFileSync(path));
  if(mode==='--run')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  const result=check(data,w);
  if(!same)assert.ok(data.shots.every(s=>s.deltas.hdr&&s.deltas.rgba));
  assert.ok(new Set(data.shots.map(s=>s.current.hdr)).size>=4);
  console.log(JSON.stringify({task,same,...result,ratio:result.current.fps/result[before].fps}));
}
