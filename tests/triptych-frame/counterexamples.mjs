// Negative controls for the offline checks. Mutate a clone in memory only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {audit,assertEquivalent} from './check.mjs';
const dir=process.argv[2]??join(ROOT,'evidence/triptych-frame');
const world=JSON.parse(readFileSync(join(dir,'quality-320.json')));
const check=data=>audit(data,world.header);
check(world);
assertEquivalent(world,structuredClone(world));
const flip=hex=>(hex[0]==='0'?'1':'0')+hex.slice(1);
const cases=[
  ['missing transport',d=>d.frames[0].passes.splice(3,1)],
  ['no motion draw',d=>d.frames[0].passes[1].draws.splice(0,1)],
  ['fewer samples',d=>d.frames[0].passes[0].targets[0][0][3]=1],
  ['low-resolution bloom',d=>d.frames[0].passes[8].targets[0][0][1]/=2],
  ['changed rewind',d=>d.frames[5].values[1]=1],
  ['missing ray surface',d=>d.frames[0].faces--],
  ['energy loss',d=>d.frames[0].points[0].rgb[2]/=2],
  ['paused state drift',d=>d.frames[3].hdr=flip(d.frames[3].hdr)]
];
for(const [name,mutate] of cases){
  const data=structuredClone(world);
  mutate(data);
  assert.throws(()=>check(data),assert.AssertionError,name);
}
const peers=[
  ['other backend',d=>d.setup.adapter.architecture+='?'],
  ['different event',d=>d.header.steps[4].key='Space'],
  ['different phase',d=>d.frames[0].phase=1],
  ['different display',d=>d.frames[1].rgba=flip(d.frames[1].rgba)],
  ['different HDR',d=>d.frames[1].hdr=flip(d.frames[1].hdr)]
];
for(const [name,mutate] of peers){
  const data=structuredClone(world);
  mutate(data);
  assert.throws(()=>assertEquivalent(world,data),assert.AssertionError,name);
}
console.log(JSON.stringify({rejectedWorkOrPhysics:cases.length,rejectedFrameContracts:peers.length}));
