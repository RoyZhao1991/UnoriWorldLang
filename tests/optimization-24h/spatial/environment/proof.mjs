import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {same,sha} from '../harness.mjs';
import {pair,info,plate,hashes,diagnostics} from './pair.mjs';
const clock=p=>(p.c.report.relationCache??[]).map(r=>p.w.i32[r.base>>2]);
const inspect=duo=>{
  same(duo);
  assert.deepEqual(clock(duo[0]),clock(duo[1]));
  return duo[0].link.api.read();
};
const test=(duo,input)=>{
  for(const p of duo)p.step(input);
  return inspect(duo);
};
function analytic(opt){
  const duo=pair(plate,{opt});
  const [before,after]=duo.map(info);
  assert.deepEqual(after.projection,[...Array.from({length:9},(_,i)=>[i+1,2,0]),...Array.from({length:4},(_,i)=>[i+11,1,10])]);
  assert.ok(after.groups.some(g=>g.width===4&&g.uses===10));
  assert.ok(after.groups.some(g=>g.width===2&&g.uses===5));
  assert.ok(before.relationWords>after.relationWords);
  const n=5,digest=createHash('sha256');
  let maxResidual=0,maxGain=0,maxFlow=0,maxPotential=0,maxBound=0;
  const steps=process.argv.includes('--smoke')?20:2048;
  let save;
  for(let t=0;t<steps;t++){
    const k=[.25+.125*(Math.floor(t/7)%5),.125,.25];
    const width=[1,.5,2];
    const film=1+Math.floor(t/13)%3/4;
    const sign=(Math.floor(t/5)&1)?-0:0;
    const padding=t,drive=1+(t%7)*.25;
    const load=t%2?drive:-drive;
    const prior=clock(duo[0]);
    const q=test(duo,{k,width,film,selector:sign,padding,drive});
    assert.equal(q.status,0);
    if(t===1)assert.deepEqual(clock(duo[0]),prior,'unused field change');
    if(t===5)assert.deepEqual(clock(duo[0]),prior.map((x,i)=>x+Number(i<10)),'signed-zero channel');
    if(t===13)assert.deepEqual(clock(duo[0]),prior.map((x,i)=>x+Number(i>=10)),'film only');
    const g=(Object.is(sign,-0)?.5:1)*k.reduce((s,x,i)=>s+x/width[i],0);
    const x=[...q.positions,q.last],delta=load/(film+n*g),rest=(load/film-delta)/n;
    const residual=x.map((u,i)=>film*u+g*x.reduce((s,v)=>s+u-v,0)-(i?0:load));
    maxResidual=Math.max(maxResidual,...residual.map(Math.abs));
    maxBound=Math.max(maxBound,...residual.map(y=>Math.abs(y)/film));
    maxPotential=Math.max(maxPotential,...x.map((u,i)=>Math.abs(u-rest-(i?0:delta))));
    maxGain=Math.max(maxGain,Math.abs(g-q.gain));
    maxFlow=Math.max(maxFlow,Math.abs(q.flux-g*delta));
    digest.update(duo[0].state);
    if(t===10)save=Buffer.from(duo[0].state);
  }
  assert.equal(maxGain,0);assert.ok(maxBound<1e-5&&maxPotential<1e-5&&maxFlow<1e-5);
  assert.ok(maxPotential<=maxBound+1e-12);
  const invalid=test(duo,{width:[0,0,0]});assert.notEqual(invalid.status,0);
  for(const p of duo)p.state.set(save);
  assert.equal(test(duo,{}).status,0);
  // The next successful projection has to win despite the wrap.
  for(const g of after.groups)duo[1].w.i32[g.base>>2]=-1;
  assert.equal(test(duo,{k:[.25,.5,.125],film:2}).status,0);
  for(const g of after.groups)assert.equal(duo[1].w.i32[g.base>>2],1);
  return {opt,steps,before,after,maxGain,maxResidual,maxFlow,maxPotential,maxBound,
    invalid:invalid.status,stateSha:digest.digest('hex'),clock:clock(duo[0])};
}
const hazards={
  ...plate,
  law:plate.law.replace('let k=b.k','let _first=6/b.joint\n  let k=b.k')
    .replace('return vec2','let _second=7/b.surface\n  return vec2')
    .replace('let area=','if b.index==2{let _third=8/a.tag}\n  let area=')
};
function trap(opt){
  const duo=pair(hazards,{opt});
  const [before,after]=duo.map(info);
  assert.deepEqual(after.projection,[]);
  assert.equal(before.standardSha,after.standardSha);
  const trace=[];
  const step=(input,trap)=>{
    const errors=[];
    for(const p of duo)try{p.step(input);}
    catch(e){errors.push({message:e.message,id:p.w.i32[0]});}
    assert.equal(errors.length,trap?2:0);
    if(trap){assert.deepEqual(errors[0],errors[1]);assert.match(errors[0].message,/division by zero/);}
    inspect(duo);
    const sample={input,error:errors[0],clock:clock(duo[0]),stateSha:sha(duo[0].state)};
    trace.push(sample);
    return sample;
  };
  step({enabled:false,tag:0,joint:0,surface:0},false);
  const j=step({enabled:true},true);
  const r=step({joint:1},true);
  assert.equal(j.clock.reduce((a,b)=>a+b),0);
  assert.equal(r.clock.reduce((a,b)=>a+b),1);
  const s=step({tag:1},true);
  assert.deepEqual(new Set([j.error.id,r.error.id,s.error.id]).size,3);
  assert.deepEqual(s.clock.slice(10),[0,0,0,0,0]);
  step({surface:1},false);
  step({surface:0},true);
  step({joint:0},true);
  step({surface:1,joint:1},false);
  return {opt,after,trace};
}
function dormant(opt){
  const noPairs=hazards.text.replace(/network plate[^]*?\n}/,
    'network plate(a:law.Cell,env:law.Bath,drive:f32){body a; environment env; inject a=drive; solve a}')
    .replace(/,law.Cell\{index:1\}.*?,air,/,',air,')
    .replace(/positions=vec4\(q.a[^]*?flux=q.pair/,'last=q.a');
  const noSolve=hazards.text.replace(/  probe pair[^]*?solve a,b,c,d,e,pair/,'  solve env')
    .replace(/positions=vec4\(q.a[^]*?flux=q.pair/,'last=q.env');
  const out=[];
  for(const [text,count] of [[noPairs,1],[noSolve,0]]){
    const duo=pair({...hazards,text},{opt});
    assert.equal(info(duo[1]).candidates,count);
    const q=test(duo,{joint:0,tag:0,surface:count});
    assert.equal(q.status,0);
    assert.equal(q.last,count?-1:0);
    out.push({count,status:q.status,last:q.last});
  }
  return out;
}
const bad=[];
for(const [code,helper] of [
  ['E0240','fn hidden()->f32{return now()}'],
  ['E0240','state global:f32=1.0\nfn hidden()->f32{return global}'],
  ['E0240','state global:f32=1.0\nfn hidden()->f32{global+=1.0;return global}'],
  ['E0471','fn hidden()->f32{return hidden()}']
]){
  const law=plate.law.replace('fn layer',helper+'\nfn layer').replace('return k/w','return k/w+hidden()');
  const ds=diagnostics({...plate,law});
  assert.ok(JSON.stringify(ds).includes(code),JSON.stringify(ds));
  bad.push({helper,code,diagnostics:ds});
}
const tests=[];
for(const opt of [true,false]){
  const t=analytic(opt);console.error('analytic',opt,t.maxPotential,t.maxBound);
  tests.push({opt,t,trap:trap(opt),dormant:dormant(opt)});
}
assert.equal(tests[0].t.stateSha,tests[1].t.stateSha);
console.log(JSON.stringify({utc:new Date(),node:process.version,hashes,mainSha:sha(plate.text),lawSha:sha(plate.law),tests,bad}));
