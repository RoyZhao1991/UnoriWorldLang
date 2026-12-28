// No browser. Mutate only cloned records. A comparison may only use
// timing rows bound to the complete, audited quality capture.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {build} from './build.mjs';
import {header} from './session.mjs';
import {audit} from './audit.mjs';
import {report} from './timing.mjs';

const flip=hex=>(hex[0]==='0'?'1':'0')+hex.slice(1);
const [dir=join(ROOT,'evidence/triptych-peers'),...sizes]=process.argv.slice(2);
for(const w of sizes.length?sizes.map(Number):[1920,3840]){
  const read=part=>JSON.parse(readFileSync(join(dir,part+'-'+w+'.json')));
  const data=read('quality'),fixture=build(w,data.header.ticks);
  const check=d=>{
    assert.deepEqual(d.header,header(fixture));
    audit(d,fixture);
  };
  check(data);
  const controls=[
    ['target population',d=>d.results.three.frames[0].output.image.coverage--],
    ['omitted groups',d=>d.results.world.frames[0].trace.dispatches[2][0]--],
    ['fewer instances',d=>d.results.babylon.frames[1].trace.draws[0][1]--],
    ['one missing range',d=>d.results.world.frames[1].trace.dispatches.pop()],
    ['fewer samples',d=>d.results.babylon.frames[0].output.msaa=1],
    ['different adapter',d=>d.results.three.setup.device.architecture+='*'],
    ['software fallback',d=>d.results.world.setup.device.isFallbackAdapter=true],
    ['swapped inputs',d=>d.header.phases.reverse()],
    ['GPU state',d=>d.results.world.frames[1].output.input=0],
    ['different build',d=>d.header.spec=flip(d.header.spec)],
    ['different atlas bytes',d=>{
      const a=d.results.three.frames[1].trace.writes.find(r=>r.bytes>1000000);
      a.sha=flip(a.sha);
    }],
    ['HDR target',d=>{
      const v=d.results.babylon.frames[0].output.image;v.hdr=flip(v.hdr);
    }],
    ['linear f32',d=>{
      const v=d.results.world.frames[1].output;v.hdr32=flip(v.hdr32);
    }],
    ['canvas',d=>{
      const v=d.results.three.frames[2].output.image;v.rgba=flip(v.rgba);
    }],
    ['invalid branch',d=>d.results.world.frames[0].output.issues.push(0)]
  ];
  for(const [name,mutate] of controls){
    const d=structuredClone(data);
    mutate(d);assert.throws(()=>check(d),assert.AssertionError,name);
  }
  if(w===320){
    console.log(JSON.stringify({w,rejectedQuality:controls.length,timing:'quality only'}));
    continue;
  }
  const timed=read('timing');
  report(fixture,data,timed);
  const cases=[
    ['different quality archive',r=>r.header.archive=flip(r.header.archive)],
    ['different timing routine',r=>r.header.code=flip(r.header.code)],
    ['missing visit',r=>r.rows.pop()],
    ['changed order',r=>r.rows.reverse()],
    ['wrong input state',r=>r.rows[1].blocks[0].samples[0][2]+=1],
    ['changed worker count',r=>r.rows[2].pool.workers--],
    ['omitted rebuild',r=>r.rows[2].pool.builds--],
    ['fewer waits',r=>r.rows[0].blocks[0].samples.pop()],
    ['fewer batch submissions',r=>r.rows[0].blocks[1].width--],
    ['completion before submission',r=>r.rows[0].blocks[0].samples[0][1]=0],
    ['wrong warmup result',r=>r.rows[1].before=flip(r.rows[1].before)],
    ['wrong final result',r=>r.rows[0].blocks[1].after=flip(r.rows[0].blocks[1].after)],
    ['instrumented page',r=>r.rows[0].setup.bytes={}]
  ];
  for(const [name,mutate] of cases){
    const d=structuredClone(timed);
    mutate(d);assert.throws(()=>report(fixture,data,d),assert.AssertionError,name);
  }
  console.log(JSON.stringify({w,rejectedQuality:controls.length,rejectedTiming:cases.length}));
}
