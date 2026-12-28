import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,src,mem,VIEW} from './util.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {buildEquation} from '../src/equation-execution.mjs';
import {liveCompute} from '../runtime/inverse.js';
import {webPage} from '../src/web.mjs';

const field='@equation fn f(p:vec2,d:vec2)->vec2{return vec2(p.x*p.x+d.y,p.y)}';
const source=field+`
input offset:vec2=vec2(0.0)
storage goals:[vec2;8]
storage hits:[vec4;24]
compute roots frame -> hits = inverse(f,goals,[-1,1,-1,1],[8,8],offset)
`;

test('only consumed scalar components invalidate an inverse map',async()=>{
  const compiled=build(source);
  const {live,buffers}=compiled.meta.compute;
  const {indices,addr}=live[0].inputs[0];
  assert.equal(indices[0],null);assert.ok(indices[1]>1);
  const b=buffers.find(b=>b.name===live[0].name);
  assert.equal(b.count,0);
  const cpu=new Int32Array(compiled.ir.memBytes/4),values=new Float32Array(cpu.buffer);
  const fixture={stats:{uploaded:b.capacity*16},buffer:n=>n,frame(){}};
  const writes=[],device={queue:{writeBuffer:(...args)=>writes.push(args)}};
  const init=liveCompute(async()=>fixture,(_,v)=>{
    if(v[indices[1]]===-1)throw new RangeError('bad map');
    return Float32Array.of(v[indices[1]],0,0,0);
  });
  const g=await init(device,compiled.meta.compute,cpu);
  assert.equal(g.stats.uploaded,0);
  g.frame();values[addr/4]=7;g.frame();
  assert.equal(writes.length,1);
  values[addr/4+1]=.25;g.frame();
  assert.equal(writes[1][2][0],.25);
  values[addr/4+1]=-1;
  assert.throws(()=>g.frame(),/bad map/);
  assert.throws(()=>g.frame(),/bad map/);
  values[addr/4+1]=NaN;
  assert.throws(()=>g.frame(),/Non-finite/);
  values[addr/4+1]=.25;g.frame();
  assert.equal(g.stats.inverseBuilds,2);
  assert.equal(g.stats.uploaded,32);
  assert.equal(writes.length,2);
});

test('an unused state is folded into a shared static table under the same budget',()=>{
  const program='universe {adaptive:false,budgetMB:4}\n'+source.replace('+d.y','').replace('[8,8]','[64,64]')+`
storage alternate:[vec4;24]
compute second tick -> alternate = inverse(f,goals,[-1,1,-1,1],[64,64],[2,3])
`;
  const {meta}=build(program);
  assert.equal(meta.compute.live,undefined);
  assert.equal(meta.compute.buffers.filter(b=>b.immutable).length,1);
  assert.equal(meta.compute.jobs[0].inverse.table,meta.compute.jobs[1].inverse.table);
  assert.match(JSON.stringify(diagnose(program.replace('p.x*p.x,','p.x*p.x+d.y,')+VIEW)),/storage budget/);
  assert.match(JSON.stringify(diagnose(source.replace('offset:vec2=vec2(0.0)','offset:f32=0.0')+VIEW)),/vec2 state/);
});

test('compiled equations keep independent parameter slots and sealed enclosures',()=>{
  const formula='@equation fn f(p:vec2,d:vec2,k:f32)->vec2{return vec2(sin(p.x+d.x),cos(p.y+d.y))*k+p/3.0}';
  const make=params=>equationModel(mem,'f',params,src(formula+VIEW).readFile);
  const m=make([[0,0],0]),{source:code,values,parametersAt}=m.execution;
  assert.equal(new Set(parametersAt.flat()).size,3);
  const a=m.image([1,2,3,4]),copy=structuredClone(a);
  for(const p of [[[.1,.2],3],[[0,0],1],[[150,-200],-2]]){
    const ref=make(p),v=values.slice();
    parametersAt.flat().forEach((slot,i)=>{v[slot]=p.flat()[i];});
    const fresh=buildEquation(code,v);
    for(let i=0;i<30;i++){
      const b=[-.3,i*.1,-1.23,1.03],out=[];
      assert.deepEqual(fresh.image(b),ref.imageSlow(b));
      fresh.sampler()(i,-i,out,0);
      assert.deepEqual(out,ref.eval(i,-i).slice(0,2));
    }
  }
  m.image([-.1,.1,-.1,.1]);
  assert.deepEqual(a,copy);
  const page=webPage(build(source,{portable:true,release:true}));
  assert.ok(page.includes('inverseBuilds'));
  assert.doesNotMatch(page,/\bnew Function\(|\beval\(/);
});

// An inverse literal is a binary64 model constant. A varying input reads
// its represented f32 state. Show why conflating those can change root count.
test('the atlas parameter is either the literal or the represented state value',()=>{
  const text='@equation fn f(p:vec2,k:f32)->vec2{return vec2(p.x*p.x+(k-16777216.0),p.y)}';
  const field=equationModel(mem,'f',[16777217],src(text+VIEW).readFile);
  const {source:program,values,parametersAt}=field.execution;
  const varying=values.slice();
  varying[parametersAt[0][0]]=Math.fround(16777217);
  const h=buildEquation(program,varying);
  const actual=[];
  h.sampler()(0,0,actual,0);
  assert.deepEqual(field.eval(0,0).slice(0,2),[1,0]);
  assert.deepEqual(actual,[0,0]);
});
