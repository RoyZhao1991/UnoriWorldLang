import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {ROOT} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';

const dir=join(ROOT,'examples/shore-power'),file=join(dir,'main.wl');

// Independent circuit reduction and 2x2 binary64 adjugate. The contact is
// a face of width 40 mm swept across a 60 mm opening. No WL geometry,
// table of expected currents, source expression evaluator or solver calls.
function reference([left,right],{slide,voltage,isolate,release}){
  const area=release?0:.04*.06*(1-slide/100);
  const resistance=area&&!isolate?1/(400*area):Infinity;
  const amps=voltage/(2+resistance+2),drop=voltage-4*amps;
  const power=amps*drop,delivered=amps*amps*2;
  const exposed=2*(.08*.06+.08*.04+.06*.04)-area;
  const film=28*exposed,link=area/(.04/80+.0006+.04/120);
  const a=8*60+film+link,b=14*60+film+link,det=a*b-link*link;
  const x=8*60*left+22*film+power/2,y=14*60*right+22*film+power/2;
  const t=[(x*b+y*link)/det,(y*a+x*link)/det];
  return {area,amps,power,drop,delivered,flux:(t[0]-t[1])*link,t,film};
}
const captions=['通电中','仅传热','已分离','电源关闭'];
function run(opt){
  const c=compile(file,{opt,portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.equal(c.proof.ok,true);
  const [dc,thermal]=c.report.networks;
  assert.equal(dc.spatial.module,'elec');
  assert.equal(thermal.spatial.module,'heat');
  assert.equal(thermal.spatial.advance.method,'backward Euler');
  assert.equal(thermal.retained.publish.thermalArea,'across_info.area');
  const [chapter]=c.meta.presentation.chapters;
  const chart=chapter.nodes.find(n=>n.id==='temps');
  assert.deepEqual(chart.series.map(x=>x.key),['inlet','outlet']);
  assert.equal(c.meta.imprints[0].owner,'meter');
  assert.equal(c.meta.imprints[0].run,'hot');
  const p=instantiate(c);p.init();
  const {api}=ports(p),input={slide:25,voltage:24,isolate:false,release:false,paused:false};
  const records=[[22,22]],errors={},hash=createHash('sha256');
  let previous=[22,22];
  function track(key,n){
    assert.ok(Number.isFinite(n),key+' at '+records.length);
    errors[key]=Math.max(errors[key]??0,Math.abs(n));
  }
  function step(change){
    Object.assign(input,change);
    api.write(input);
    const prior=api.read();
    p.tick();
    const out=api.read();
    assert.equal(out.status,0,'step '+records.length+' '+JSON.stringify(input));
    if(input.paused){assert.deepEqual(out,prior);return out;}
    const r=reference(previous,input);
    previous=r.t;
    assert.equal(out.updates,records.length);
    assert.equal(out.origin,input.isolate?3:1);
    assert.equal(out.active,r.amps>0);
    assert.equal(out.note,!r.area?2:input.isolate?1:input.voltage===0?3:0);
    assert.equal(out.degree,Math.round(Math.max(out.inlet,out.outlet)));
    assert.equal(out.peak,input.voltage**2/16);
    assert.ok(out.loss<=out.peak+2e-5&&out.loss>=0);
    track('area',out.area/1e4-r.area);
    track('thermalArea',out.thermalArea-r.area);
    track('amps',out.amperes-r.amps);
    track('drop',out.drop-r.drop);
    track('load',out.delivered-r.delivered);
    track('watts',out.loss-r.power);
    track('electricBalance',input.voltage*out.amperes-2*out.amperes**2-out.delivered-out.loss);
    track('inlet',out.inlet-r.t[0]);
    track('outlet',out.outlet-r.t[1]);
    track('flux',out.flux-r.flux);
    const [a,b]=records.at(-1);
    track('heatBalance',60*(8*(out.inlet-a)+14*(out.outlet-b))+r.film*(out.inlet+out.outlet-44)-out.loss);
    if(!r.area)assert.equal(Math.abs(out.flux),0);
    records.push([out.inlet,out.outlet]);
    for(const [i,row] of chart.rows.entries()){
      const past=records[Math.max(0,out.updates-(8-i)*60)];
      assert.equal(out[row.inlet.slice(9,-1)],past[0]);
      assert.equal(out[row.outlet.slice(9,-1)],past[1]);
    }
    if(out.updates%67===0){
      const before=p.hash();
      p.view(.25,1920,1080);p.view(.5,390,844);
      assert.equal(p.hash(),before);
    }
    hash.update(JSON.stringify(out));
    return out;
  }
  const shots=[];
  function capture(out){
    const {amperes,loss,area,thermalArea,flux,inlet,outlet,origin,note}=out;
    shots.push({slide:input.slide,amperes,loss,area,thermalArea,flux,inlet,outlet,origin,mode:captions[note]});
  }
  const sweep=[];
  for(let slide=0;slide<=100;slide++){
    const out=step({slide});
    sweep.push(out.loss);
    if([0,74,100].includes(slide))capture(out);
  }
  const peak=sweep.indexOf(Math.max(...sweep));
  assert.equal(peak,74);
  for(let i=1;i<sweep.length;i++)assert.ok(i<=peak?sweep[i]>sweep[i-1]:sweep[i]<sweep[i-1]);
  for(let i=0;i<480;i++)step({slide:74});
  const coated=step({isolate:true});
  capture(coated);
  assert.ok(!coated.active&&coated.thermalArea>0&&coated.flux>0);
  capture(step({release:true,isolate:false}));
  capture(step({release:false}));
  for(let i=0;i<40;i++)step({slide:i,paused:true});
  step({paused:false,voltage:0});
  for(let i=0;i<1800;i++){
    step({release:i%23===1,isolate:i%41<5,slide:i*19%101,voltage:i*13%37});
  }
  const [base,end]=p.meta.stateRange;
  const state=p.i32.subarray(base/4,end/4),save=state.slice();
  const play=()=>{
    const result=[];
    for(let i=0;i<90;i++){
      api.write({voltage:i%37,slide:i,release:i===0,isolate:i%9===0});
      p.tick();result.push(p.hash());
    }
    return result;
  };
  const first=play();state.set(save);
  assert.deepEqual(play(),first);
  return {ticks:records.length-1,shots,errors,outputs:hash.digest('hex'),replay:first.at(-1)};
}

test('shore power · the same geometry drives a DC interface, retained heat, glyph and chart',t=>{
  const a=run(false),b=run(true);
  assert.deepEqual(a,b);
  t.diagnostic(JSON.stringify(b));
  // Heat conservation is checked from public f32 readings and amplified
  // by 60 Hz. Temperatures are checked directly against the reference.
  for(const [k,limit] of Object.entries({area:1e-9,thermalArea:1e-9,amps:4e-6,drop:8e-6,
    load:6e-5,watts:6e-5,electricBalance:8e-5,inlet:2e-5,outlet:2e-5,flux:2e-5,heatBalance:.008}))
    assert.ok(b.errors[k]<limit,k+' '+b.errors[k]);
});

test('shore power · both bundled faces cover the authored text and tabular digits',()=>{
  const text=readFileSync(file,'utf8'),glyphs=new Set([...text].filter(c=>!/[\r\n\t]/.test(c)));
  for(const face of ['B','C']){
    const stem=join(dir,'fonts','UnoriSans02-'+face);
    const meta=JSON.parse(readFileSync(stem+'.json','utf8'));
    assert.equal(meta.woff2Sha256,createHash('sha256').update(readFileSync(stem+'.woff2')).digest('hex'));
    assert.deepEqual([...glyphs].filter(c=>!meta.coverage.includes(c)),[]);
    for(const ch of '0123456789')assert.ok(meta.glyphs[ch+'.tnum']);
  }
});
