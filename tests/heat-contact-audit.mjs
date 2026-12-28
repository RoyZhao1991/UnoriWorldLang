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
import {explainNetwork} from '../src/network.mjs';

export const file=join(ROOT,'examples/heat-contact/main.wl');
export function build(){
  const c=compile(file,{portable:true,release:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  const [n]=c.report.networks;
  assert.deepEqual(n.spatial.bodies,['core','pad','sink']);
  assert.equal(n.spatial.candidates.length,6);
  assert.equal(n.balances.length,3);
  assert.equal(c.report.relationCache.length,6);
  return c;
}
// Independent steady-state reduction of two series branches in parallel.
// All areas are calculated directly in mm² from the drawing.
export function reference({lift,slide,ceramic,isolate}){
  const shared=lift===0?50*Math.min(50,54-slide):0;
  const withAir=(x,y,z,covered)=>18*(2*(x*y+x*z+z*y)-covered)/1e6;
  const hc=withAir(50,12,50,2500+shared),hs=withAir(58,28,50,shared),hp=withAir(76,16,68,2500);
  const inferredGain=shared/1e6/(.006/4+.014/(ceramic?.24:205)+.0002);
  const effectiveGain=isolate?0:inferredGain;
  const gp=.0025/(.006/4+.008/.42+.0002);
  const path=(a,b)=>a*b/(a+b);
  const rise=18/(hc+path(effectiveGain,hs)+path(gp,hp));
  const watts=rise*path(effectiveGain,hs),pathToBase=rise*path(gp,hp);
  return {hot:24+rise,top:24+watts/hs,bottom:24+pathToBase/hp,watts,pathToBase,toAir:rise*hc,
    area:shared/100,inferredGain,effectiveGain,inferredLaw:shared?2:0,kind:shared?3:0,source:isolate?3:1};
}
export function check(u,o){
  const r=reference(u);
  assert.equal(o.status,0,JSON.stringify({u,o}));
  for(const k of ['inferredLaw','kind','source'])assert.equal(o[k],r[k]);
  const max=(...keys)=>Math.max(...keys.map(k=>Math.abs(r[k]-o[k])));
  const temp=max('hot','top','bottom'),flow=max('watts','pathToBase','toAir');
  const power=Math.abs(o.watts+o.pathToBase+o.toAir-18);
  assert.ok(temp<.0002&&flow<.00005&&power<.00005&&o.residual>=0&&o.residual<.00005&&
    max('inferredGain','effectiveGain')<.000002&&max('area')<.00001,JSON.stringify({u,r,o}));
  if(!r.watts)assert.equal(Math.abs(o.watts),0);
  return {temp,flow,power,residual:o.residual};
}
export function sweep(c){
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  const result={cases:0,temp:0,flow:0,power:0,residual:0,rounding:[],sample:[]};
  const first=api.read();
  for(const isolate of [false,true])for(const ceramic of [false,true])
    for(let lift=0;lift<=30;lift++)for(let slide=0;slide<=45;slide++){
      const u={lift,slide,ceramic,isolate};
      api.write(u);w.tick();
      const o=api.read(),e=check(u,o),r=reference(u);
      for(const k in e)result[k]=Math.max(result[k],e[k]);
      result.cases++;
      if(!slide&&!lift||(!ceramic&&!isolate&&((!lift&&slide===45)||(lift===1&&!slide))))
        result.sample.push({u,o});
      for(const key of ['hot','top','bottom','watts','area'])
        if(o[key].toFixed(1)!==r[key].toFixed(1))result.rounding.push({u,key,value:o[key],ref:r[key]});
    }
  api.write({lift:0,slide:0,isolate:false,ceramic:false});w.tick();
  const restored=api.read();
  assert.deepEqual({...restored,updates:first.updates},first);
  for(let i=0;i<60;i++){
    api.write({aspect:1+i/100});w.tick();
    assert.equal(api.read().updates,restored.updates);
  }
  assert.equal(result.cases,5704);
  return result;
}
export function audit(r){
  const c=build();
  assert.equal(r.source,digest(readFileSync(file)));
  assert.equal(r.release,digest(webPage(c)));
  assert.deepEqual(r.equations,explainNetwork(c.report.networks[0]).split('\n'));
  assert.deepEqual(r.sweep,sweep(c));
  assert.equal(r.views.length,2);
  for(const [i,v] of r.views.entries()){
    assert.deepEqual([v.width,v.height],i?[390,844]:[1280,720]);
    assert.deepEqual(v.selections,['cold','hot','base']);
    assert.equal(v.steps.length,9);
    assert.ok(v.warm>15&&v.cool>30);
    let prior=0;
    for(const s of v.steps){
      const {u,o}=s;
      check(u,o);
      assert.equal(s.issue,null);assert.deepEqual(s.errors,[]);
      assert.deepEqual(s.raw,[o.hot,o.top,o.bottom]);
      assert.deepEqual(s.shown,s.raw.map(x=>x.toFixed(1)));
      assert.ok(s.caption.includes(o.watts.toFixed(1)+' W')&&s.caption.includes(o.area.toFixed(1)+' cm²'));
      assert.deepEqual(s.notes.map(n=>n.key),['cold','hot','base']);
      let tail=0;
      for(const [j,n] of s.notes.entries()){
        assert.equal(n.status,'placed');
        assert.deepEqual(n.at,[o.topPin,o.corePin,o.padPin][j]);
        assert.ok(n.text.includes([o.top,o.hot,o.bottom][j].toFixed(1)+' °C'));
        assert.ok(n.box[0]>=0&&n.box[1]>=tail&&n.box[0]+n.box[2]<=1.00001&&n.box[1]+n.box[3]<=1);
        tail=n.box[1]+n.box[3];
      }
      if(prior)assert.equal(o.updates,prior+1);
      prior=o.updates;
    }
    assert.deepEqual(v.steps.map(s=>Object.values(s.u)),[[0,0,false,false],[30,0,false,false],
      [0,0,false,false],[0,45,false,false],[0,45,true,false],[0,45,true,true],
      [0,0,true,true],[0,0,false,true],[0,0,false,false]]);
  }
  return {source:r.source,release:r.release,views:r.views.length,steps:r.views.map(x=>x.steps.length),...r.sweep,sample:undefined};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const path=process.env.WL_HEAT_REPORT||join(ROOT,'evidence/heat-contact.json');
  console.log(JSON.stringify(audit(JSON.parse(readFileSync(path)))));
}
