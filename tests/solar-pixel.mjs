// Diagnostic only. Copy the live f32 bit pattern into three exactly
// representable integers at the final output of the unrounded transport.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {focus,originalDisk} from './focus.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {press} from './resident-rays.mjs';
import {linearFrame} from './ray-linear.mjs';
import {webPage} from '../src/web.mjs';
const entry=join(ROOT,'acceptance/07/mirror-disk.wl');
const source=readFileSync(entry,'utf8').replace('angle=0.0','angle=11deg')
  .replace('angle=30deg','angle=23deg').replace('angle=90deg','angle=78deg')
  .replaceAll('0.53deg','0.31deg').replace('diameter=2deg','diameter=1.25deg');
const output='return vec4f(min(c,vec3f(62000.0)),z);';
const dump='let u=bitcast<u32>(c.y); return vec4f(f32(u&2047u),f32((u>>11u)&2047u),f32(u>>22u),z);';
const original=webPage(focus(source,{entry,legacyStore:true,lowering:originalDisk}));
const corrected=webPage(focus(source,{entry,lowering:originalDisk}));
assert.equal(original.split(output).length,2);
const pages={original,bits:original.replace(output,dump),corrected};
const values={};
for(const [id,dir] of [['original','implicit'],['corrected','.']]){
  const record=JSON.parse(readFileSync(join(ROOT,'evidence/solar-disk',dir,'holdout.json')));
  assert.equal(digest(pages[id]),record.header.builds.paired.page);
}
await openPages(320,pages,async open=>{
  for(const id of Object.keys(pages))await open(id,async p=>{
    await press(p,'KeyH','Digit1','KeyP');
    const {hdr}=await linearFrame(p,[154,91,155,92]);
    values[id]=hdr;
  });
});
const [x,y,z]=values.bits;
assert.ok(values.bits.every(n=>Number.isInteger(n)&&n>=0&&n<=2047));
const value=new Float32Array(Uint32Array.of(x|(y<<11)|(z<<22)).buffer)[0];
console.log(JSON.stringify({...values,value}));
assert.ok(Math.abs(value-values.corrected[1])<=1/2048);
