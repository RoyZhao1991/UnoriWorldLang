import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {webPage} from '../src/web.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';

export const file=join(ROOT,'examples/optical-route/main.wl');
export function build(){
  const c=compile(file,{portable:true,release:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  assert.deepEqual(c.report.dynamicCapacity,{upper:4780,capacity:4780});
  const [n]=c.report.networks;
  assert.equal(n.relations.length,3);
  assert.ok(n.relations.every(e=>e.law==='potential'));
  assert.deepEqual(n.balances.map(x=>x.node),['entry','exit']);
  assert.deepEqual(c.report.onChange[0].inputs.slice().sort(),['main.index','main.reach']);
  assert.equal(c.report.opticalModels?.length??0,0);
  assert.equal(c.meta.imprints[0].morph,.36);
  return c;
}

// Independent scalar Snell invariant. Use the nominal inputs, without
// reading the graph or differentiating the WL optical path function.
export const fields=['airAngle','glassAngle','waterAngle'];
export function reference(reach,index){
  let a=0,b=1;
  const span=(m,n,h)=>h*m/Math.sqrt((n-m)*(n+m));
  for(let i=0;i<58;i++){
    const p=(a+b)*.5,total=span(p,1,32)+span(p,index,36)+span(p,1.333,40);
    if(total<reach)a=p;else b=p;
  }
  const p=(a+b)*.5;
  const entry=span(p,1,32),exit=entry+span(p,index,36);
  const [airAngle,glassAngle,waterAngle]=[1,index,1.333].map(x=>180/Math.PI*Math.asin(p/x));
  return {entry,exit,airAngle,glassAngle,waterAngle};
}

export function checkPhysical(reach,index,o){
  const exact=reference(reach,index);
  assert.equal(o.status,0,JSON.stringify({reach,index,o}));
  assert.ok(o.entry>0&&o.entry<o.exit&&o.exit<reach);
  const pos=Math.max(Math.abs(o.entry-exact.entry),Math.abs(o.exit-exact.exit));
  const angle=Math.max(...fields.map(k=>Math.abs(o[k]-exact[k])));
  const s=[1,index,1.333].map((n,i)=>n*Math.sin(o[fields[i]]*Math.PI/180));
  const invariant=Math.max(...s)-Math.min(...s);
  assert.ok(pos<.001&&angle<.001&&invariant<.00002&&o.residual>=0&&o.residual<.00001,
    JSON.stringify({reach,index,o,exact,pos,angle,invariant}));
  return {pos,angle,invariant,exact};
}

export function sweep(c){
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  const result={cases:0,angle:0,pos:0,invariant:0,residual:0,boundary:[]};
  for(let reach=20;reach<=180;reach++)for(let v=130;v<=190;v++){
    const index=v/100;
    api.write({reach,index});p.tick();
    const o=api.read(),ref=checkPhysical(reach,index,o);
    result.cases++;
    for(const field of ['angle','pos','invariant'])result[field]=Math.max(result[field],ref[field]);
    result.residual=Math.max(result.residual,o.residual);
    for(const k of fields)if(Math.round(o[k]*10)!==Math.round(ref.exact[k]*10)){
      result.boundary.push({reach,index,field:k,author:o[k],reference:ref.exact[k]});
    }
  }
  const prev=api.read();
  for(let i=0;i<180;i++){
    api.write({aspect:1+i/300,elapsed:i/60});p.tick();
    assert.deepEqual(api.read(),prev);
  }
  assert.equal(result.cases,9821);
  assert.deepEqual(result.boundary,[]);
  return result;
}

export function audit(r){
  const c=build();
  assert.equal(r.source,digest(readFileSync(file)));assert.equal(r.release,digest(webPage(c)));
  assert.deepEqual(r.sweep,sweep(c));
  assert.equal(r.views.length,8);
  assert.deepEqual(r.visible.map(v=>[v.width,v.height]),[[1280,720],[390,844]]);
  assert.ok(r.visible.every(v=>v.bright>80&&v.cool>150));
  for(const [i,s] of r.views.entries()){
    assert.deepEqual([s.width,s.height],i<4?[1280,720]:[390,844]);
    assert.deepEqual([s.reach,s.index],[[i<4?132:20,1.3],[180,1.3],[180,1.9],[20,1.9]][i%4].map(Math.fround));
    assert.equal(s.issue,null);assert.deepEqual(s.diagnostics,[]);
    assert.equal(s.ink.status,1);assert.equal(s.ink.points,4608);
    assert.equal(s.ink.progress,1);
    assert.equal(s.ink.path,'{outputs.airAngle}');
    const {output:o}=s;
    checkPhysical(s.reach,s.index,o);
    assert.deepEqual(s.raw,fields.map(k=>o[k]));
    assert.deepEqual(s.shown,fields.map(k=>o[k].toFixed(1)));
    assert.equal(s.run,s.shown[0]+'°');assert.equal(s.ink.text,s.run);
    assert.equal(s.ink.value,String(o.airAngle));
    assert.ok(s.caption.includes(s.run));
    assert.ok(s.scroll.every(x=>x<=3));
    const [l,t,w,h]=s.ink.fit;
    assert.ok(w>0&&h>0&&l>=0&&t>=0&&l+w<=1.000001&&t+h<=1.000001);
    assert.ok(s.occupied.length>=4);
    for(const [x,y,a,b] of s.occupied)
      assert.ok(l+w<=x+1e-6||x+a<=l+1e-6||t+h<=y+1e-6||y+b<=t+1e-6);
  }
  assert.deepEqual(r.selection,[['air','glass','air'],['air','glass','air']]);
  return {source:r.source,release:r.release,views:r.views.length,sweep:r.sweep};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const out=process.env.WL_ROUTE_REPORT||join(ROOT,'evidence/optical-route.json');
  console.log(JSON.stringify(audit(JSON.parse(readFileSync(out)))));
}
