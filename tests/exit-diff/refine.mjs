// Offline second reference for extrema that the general three-pane
// classifier did not certify. Original observations remain immutable.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {target} from '../triptych-reference.mjs';
import {probeAt} from '../continuation/critical.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {band} from '../triptych-frame/band.mjs';
import {pixel} from './stats.mjs';
import {decode} from "./compare.mjs";

const [mode='--audit',dir=join(ROOT,'evidence/exit-diff'),...widths]=process.argv.slice(2);
assert.ok(['--record','--audit'].includes(mode));
function bounds(observed,rgbRange){
  const relative=values=>rgbRange.map((range,c)=>{
    assert.ok(range.every(v=>Number.isFinite(v)&&v>0));
    return Math.max(...range.map(v=>Math.abs(values[c]/v-1)));
  });
  return {rgbRange,before:observed.before,after:observed.after,
    beforeRelative:relative(observed.before),afterRelative:relative(observed.after)};
}
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const h=w*9/16,path=kind=>join(dir,kind+'-'+w+'.json');
  const load=kind=>JSON.parse(readFileSync(path(kind)));
  const data=load('diff'),summary=load('summary'),initial=load('reference');
  const hash=digest(JSON.stringify(data));
  assert.equal(hash,summary.diff);assert.equal(hash,initial.diff);
  const refined=[],unresolved=[],sampleChanges=[];
  for(const point of initial.points){
    if(!point.unknown)continue;
    const {x,y,tick,phase,i}=point;
    const [px,py]=target(x,y,w);
    // Cobalt-only isolation cannot claim a lower side-wall or another pane.
    if(py<=.31){unresolved.push({x,y,tick,phase,i,px,py,reason:'below Cobalt'});continue;}
    const ref=probeAt(x,y,w,phase);
    assert.ok(ref.margin>1e-6);
    refined.push({x,y,tick,phase,i,px,py,margin:ref.margin,roots:ref.roots.length,
      ...bounds(point,ref.rgbRange)});
  }
  for(const frame of summary.rows){
    if(!frame.sampleRGB)continue;
    const {tick,phase,i}=frame;
    const selection=band(w,tick,phase),row=data.rows.find(r=>r.i===i);
    const present=new Set(selection.ids);
    const raw=decode(row,w*h);
    for(let j=0;j<raw.length;j+=28){
      const k=raw.readUInt32LE(j);
      if(!present.has(k))continue;
      const x=k%w,y=Math.floor(k/w);
      const p=pixel(w,h,row,x,y);
      if(p.before.every((v,c)=>v===p.after[c]))continue;
      const r=reference(x,y,w,phase);
      const ref=r.complete?r:probeAt(x,y,w,phase);
      sampleChanges.push({x,y,tick,phase,i,roots:ref.roots.length,...bounds(p,ref.rgbRange)});
    }
  }
  assert.equal(sampleChanges.length,summary.result.sampleRGB);
  const out={w,h,diff:hash,refined,unresolved,sampleChanges};
  if(mode==='--record')writeFileSync(path('refined'),JSON.stringify(out)+'\n',{flag:'wx'});
  assert.deepEqual(load('refined'),out);
  console.log({w,refined:refined.length,unresolved:unresolved.length,sampleChanges:sampleChanges.length});
}
