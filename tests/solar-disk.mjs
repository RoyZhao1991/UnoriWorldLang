// Recompile the WL inputs on every audit, retain only full-frame hashes
// and two raw windows including the high-curvature fold and the single root.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {diskFocus as focus,originalDisk} from './focus.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {webPage} from '../src/web.mjs';
import {frame} from './grazing-replay.mjs';
import {displayed} from './ray-linear.mjs';
import {press} from './resident-rays.mjs';
import {crop,singleCrop,rotations} from './focus-roots-reference.mjs';
import {disk} from './solar-disk-reference.mjs';

const [action='--audit',output,suite='quality',conversion='explicit',chart='historical']=process.argv.slice(2);
assert.ok(['quality','holdout'].includes(suite));
const file=output||join(ROOT,'evidence/solar-disk',suite+'.json');
assert.ok(['--run','--audit'].includes(action));
const entry=join(ROOT,'acceptance/07/mirror-disk.wl'),original=readFileSync(entry,'utf8');
assert.ok(['implicit','explicit'].includes(conversion));
assert.ok(['historical','current'].includes(chart));
const current=chart==='current';
const legacyStore=conversion==='implicit';
const holdout=suite==='holdout';
const poses=holdout?{KeyH:11,KeyD:23,KeyV:78}:rotations;
const diameters=holdout?[.31,1.25]:[.53,2];
// Change the input only. Camera, glass, occluders, material, sample
// count, seed budget, regions and independent integrator are unchanged.
const source=holdout?original.replace('angle=0.0','angle=11deg')
  .replace('angle=30deg','angle=23deg').replace('angle=90deg','angle=78deg')
  .replaceAll('0.53deg','0.31deg').replace('diameter=2deg','diameter=1.25deg'):original;
const regions=[[154,87,166,93],singleCrop];
const variants=['point','general','storage','paired'],pages={};
const steps=Object.entries(poses).flatMap(([rot,angle])=>[0,1,2,3].flatMap(stop=>
  [['KeyP',0],['KeyS',diameters[0]],['KeyF',diameters[1]]].map(([key,degrees])=>({rot,angle,stop,key,degrees}))));
function sample(regions){
  let bytes='';
  for(const [x0,y0,x1,y1] of regions)
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=y*320+x;
      bytes+=String.fromCharCode(...capture.hdr.subarray(i*8,i*8+6),...capture.rgba.subarray(i*4,i*4+3));
    }
  return btoa(bytes);
}
const header={source:digest(source),probe:digest([sample,frame,press].join('\n')),regions,builds:{}};
for(const id of variants){
  const general=id==='general',point=id==='point';
  const code=point?source.replace('source_angle:diameter','source_angle:0.0'):source;
  const c=focus(code,{entry,legacyStore,general,lowering:general?{analytic:true,legacyDisk:!current}:current?undefined:originalDisk});
  const f=c.report.rayPlan.features;
  assert.ok(c.proof.ok&&f.solarDifferentials&&f.solarCaustics);
  assert.equal(f.pairedProbes,!general);
  assert.equal(f.solarDiskSamples,point?undefined:16);
  assert.equal(c.meta.cinema.raySunPaths,9);
  pages[id]=id==='storage'?webPage(c,undefined,{uniformRayNodes:false}):webPage(c);
  header.builds[id]={wasm:digest(c.wasm),page:digest(pages[id])};
}
if(action==='--run'){
  const rows=steps.map(step=>({step}));
  await openPages(320,pages,async visit=>{
    for(const id of variants)await visit(id,async p=>{
      for(const row of rows){
        const {rot,stop,key}=row.step;
        await press(p,rot,'Digit'+stop,key);
        row[id]=await p.ev('('+frame+')(0,320)',60000);
        if(id==='point'||id==='paired')row[id+'Samples']=await p.ev('('+sample+')('+JSON.stringify(regions)+')');
      }
    });
  });
  writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
}
const data=JSON.parse(readFileSync(file));
assert.deepEqual(data.header,header);
assert.deepEqual(data.rows.map(r=>r.step),steps);
function half(word){
  const e=word>>10;
  assert.ok(e<31);
  return e?(1+(word&1023)/1024)*2**(e-15):word*2**-24;
}
const results={};
function compare(name,want,bytes,p,x,y,k,step){
  const actual=half(bytes.readUInt16LE(p+2*k));
  const delta=Math.abs(want-actual);
  const diff=Math.abs(displayed(x,y,want)-bytes[p+6+k]);
  const r=results[name]??={n:0,mean:0,max:0,over:0,codes:0};
  r.n++;r.mean+=delta;
  if(delta>.002)r.over++;
  if(delta>r.max){r.max=delta;r.worst={x,y,k,...step,want,actual};}
  r.codes=Math.max(r.codes,diff);
}
for(const [i,row] of data.rows.entries()){
  const {point,general,paired,step}=row;
  assert.deepEqual(general,paired);
  assert.deepEqual(row.storage,paired);
  assert.equal(paired.faces,step.stop?18:16);assert.equal(paired.ticks,i+1);
  assert.ok(!paired.adapter.fallback);
  for(const k of ['ticks','faces','state','adapter','bytes','wasm'])assert.deepEqual(point[k],paired[k]);
  for(const k of ['hdr','rgba']){
    for(const r of [point,paired])assert.match(r[k],/^[a-f0-9]{64}$/);
    assert.equal(point[k]===paired[k],step.degrees===0);
    assert.equal(point[k],data.rows[i-i%3].point[k]);
  }
  const a=Buffer.from(row.pointSamples,'base64'),b=Buffer.from(row.pairedSamples,'base64');
  assert.equal(a.length,b.length);
  if(!step.degrees)assert.deepEqual(a,b);
  let p=0;
  for(const [index,[x0,y0,x1,y1]] of regions.entries()){
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++,p+=9){
      const area=index?'single':x>=crop[0]&&x<crop[2]?'centre':'edge';
      const rgb=disk(x,y,{...step,diameter:step.degrees*Math.PI/180});
      for(let k=0;k<3;k++){
        const key=step.degrees+'/'+area;
        compare(key,rgb[k],b,p,x,y,k,step);
        if(step.degrees)compare(key+'/old',rgb[k],a,p,x,y,k,step);
      }
    }
  }
  assert.equal(p,a.length);
}
for(const r of Object.values(results))r.mean/=r.n;
console.log(JSON.stringify(results,null,2));
// Regression bounds for this experiment. Retain the actual residual counts
// even when the finite disk substantially improves over a single direction.
for(const area of ['edge','centre','single']){
  const z=results['0/'+area];
  assert.equal(z.n,area==='single'?288:1296);
  assert.ok(z.max<.001&&z.over===0&&z.codes<=1);
  for(const angle of diameters){
    const id=angle+'/'+area,r=results[id],old=results[id+'/old'];
    assert.ok(r.n===z.n&&r.n===old.n);
    if(holdout){
      // Characterize every residual. Require the two broad bands
      // to improve over the point approximation at unseen orientations.
      if(area==='edge')assert.ok(r.mean<old.mean&&r.max<old.max&&r.codes<=old.codes,id);
      continue;
    }
    assert.ok(r.mean<old.mean&&r.max<old.max&&r.codes<=old.codes&&r.over<=old.over,id);
    assert.ok(r.mean<.03&&r.max<.13&&r.codes<20,id);
    if(area==='centre'&&angle===.53)assert.ok(r.mean<.0002&&r.max<.008&&r.codes<=2);
    if(area==='single')assert.ok(r.mean<.001&&r.max<.01);
  }
}
