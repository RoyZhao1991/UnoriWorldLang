import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

export const file=join(ROOT,'examples/heat-paths/main.wl');
export function build(release){
  const c=compile(file,{portable:true,release,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  return c;
}

// Independently invert the three-node conductance matrix by cofactors.
// Temperatures below are excesses over ambient. No WL solver or library.
function reference(power,cooling){
  // In units of 1/75 W/K, all five conductances are integers. The
  // numerators and determinant stay exact within the tested slider ranges.
  const a=900,b=120,c=1000,d=81,e=cooling*9;
  const C=a+b,P=a+c+d,F=b+c+e;
  const det=C*(P*F-c*c)-a*a*F-b*b*P-2*a*b*c;
  const x=power*(P*F-c*c),y=power*(a*F+b*c),z=power*(b*P+a*c);
  const numerators=[24*det+75*x,24*det+75*y,24*det+75*z,e*z,d*y];
  assert.ok(det>0&&numerators.every(Number.isSafeInteger)&&x>y&&y>z&&z>0);
  assert.equal(d*y+e*z,power*det);
  return {exact:numerators.map(v=>v/det),rounded:numerators.map(v=>Math.floor((2*v+det)/(2*det)))};
}

export function sweep(c){
  const p=instantiate(c);p.init();
  const {api}=ports(p),boundary=[];
  let maxResidual=0,cases=0;
  for(let power=60;power<=240;power++)for(let cooling=24;cooling<=96;cooling++){
    api.write({power,cooling});p.tick();
    const o=api.read(),{exact,rounded}=reference(power,cooling);
    assert.equal(o.status,0);
    assert.equal(o.airWatts+o.caseWatts,power);
    assert.ok(o.error>=0&&o.error<.001);
    maxResidual=Math.max(maxResidual,o.error);
    ['junction','spreader','blades','airWatts','caseWatts'].forEach((field,j)=>{
      if(o[field]===rounded[j])return;
      // Keep the first disagreements visible even at rounding thresholds.
      boundary.push({power,cooling,field,reference:exact[j],rounded:rounded[j],shown:o[field]});
      assert.fail('Wrong displayed reading '+JSON.stringify(boundary.at(-1)));
    });
    cases++;
  }
  return {cases,maxResidual,boundary};
}

export function reading(s){
  const {width,height,power,cooling,output:o,ink}=s;
  assert.equal(s.issue,null);
  assert.deepEqual(s.diagnostics,[]);
  assert.equal(o.status,0);
  assert.ok(o.error>=0&&o.error<.001);
  assert.deepEqual([o.junction,o.spreader,o.blades,o.airWatts,o.caseWatts],reference(power,cooling).rounded);
  assert.equal(o.airWatts+o.caseWatts,power);
  assert.equal(s.caption,'芯片温度 '+o.junction+' °C。散热片带走 '+o.airWatts+' W，其余 '+o.caseWatts+' W 经机壳散出。');
  assert.deepEqual(s.bars,[o.junction,o.spreader,o.blades]);
  assert.deepEqual(s.chart,[o.junction,o.spreader,o.blades]);
  assert.deepEqual(s.sliders,[power,cooling]);
  assert.ok(Math.abs(s.aspect-width/height)<1e-6);
  assert.equal(ink.status,1);
  assert.equal(ink.points,3584);
  assert.equal(ink.path,'{outputs.junction}');
  assert.equal(ink.key,'chip');
  assert.equal(ink.clusters,String(o.junction).length);
  for(const token of [s.run,ink.text,ink.value])assert.equal(token,String(o.junction));
  assert.equal(ink.selected,s.selected==='chip');
  assert.equal(s.pressed,String(ink.selected));
  for(const k of ['box','target']){
    assert.ok(s[k][2]>0&&s[k][3]>0);
    assert.ok(s[k].every((x,i)=>Math.abs(x-ink[k][i])<1e-6));
  }
  const [l,t,w,h]=ink.fit;
  assert.ok(l>=0&&t>=0&&w>0&&h>0&&l+w<=1.000001&&t+h<=1.000001);
  assert.ok(Math.abs(w/h-s.box[2]/s.box[3])<1e-5);
  assert.equal(s.occupied.length,4);
  for(const [x,y,a,b] of s.occupied)
    assert.ok(l+w<=x+1e-6||x+a<=l+1e-6||t+h<=y+1e-6||y+b<=t+1e-6);
  assert.ok(s.scroll.every(n=>n<=3),'scroll overflow '+JSON.stringify(s.scroll));
}

export function audit(r){
  const c=build(true);
  assert.equal(r.source,digest(readFileSync(file)));
  assert.equal(r.release,digest(webPage(c)));assert.equal(r.manual,digest(webPage(build(false))));
  assert.equal(c.meta.imprints[0].morph,.38);
  assert.deepEqual(r.sweep,sweep(c));
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  assert.equal(r.views.length,8);
  for(const [i,s] of r.views.entries()){
    reading(s);
    assert.deepEqual([s.width,s.height],i<4?[1280,720]:[390,844]);
    assert.deepEqual([s.power,s.cooling],[[i<4?180:60,24],[240,24],[240,96],[60,96]][i%4]);
    api.write({power:s.power,cooling:s.cooling});p.tick();
    assert.deepEqual(JSON.parse(JSON.stringify(api.read())),s.output);
    assert.equal(s.ink.progress,1);
  }
  assert.equal(r.selection.length,2);
  for(const sel of r.selection)assert.deepEqual(sel,['chip','fin','chip']);
  assert.equal(r.visible.length,2);
  for(const shot of r.visible)assert.ok(shot.warm>25&&shot.cool>25);
  const m=r.motion;
  assert.equal(m.initialHash,m.restoredHash);
  assert.equal(m.reuseHash,m.repeatHash);
  assert.equal(m.sameTickReads,m.repeatReads);
  assert.equal(m.controlTime,m.interruptTime);
  assert.deepEqual([m.digitBoundary.from,m.digitBoundary.to,m.digitBoundary.normalized],['89','108',0]);
  assert.ok(m.digitBoundary.pixel<.01);
  assert.equal(m.maxInkJump,0);assert.ok(m.maxPixelJump<.01);
  assert.ok(m.beforeProgress>0&&m.beforeProgress<1&&m.middleProgress>0&&m.middleProgress<1);
  assert.equal(m.restartProgress,0);assert.equal(m.endProgress,1);
  assert.equal(m.endSet,m.directSet);
  assert.equal(m.restoredSet,m.initialSet);
  assert.equal(m.resizeSet,m.resizeDirect);
  assert.ok(m.projectionError<2e-6);
  return {release:r.release,views:r.views.length,interrupted:m.maxPixelJump,projection:m.projectionError,sweep:r.sweep};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const filename=process.env.WL_HEAT_REPORT||join(ROOT,'evidence/heat-paths.json');
  console.log(JSON.stringify(audit(JSON.parse(readFileSync(filename)))));
}
