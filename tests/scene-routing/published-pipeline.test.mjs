import assert from 'node:assert/strict';
import {scenePipelines} from '../../runtime/scene-pipelines.js';
import {gpuPrograms} from '../../runtime/programs.js';

function lab(max=64,chars=2**21){
  let next,serial=0;
  const calls=[],probes=[];
  const create=d=>({id:++serial,...d});
  function asynchronous(d){
    calls.push(d);
    const current=next;next=undefined;
    if(current)return current.promise;
    return Promise.resolve(create({pipeline:true}));
  }
  const device={createShaderModule:create,createBindGroupLayout:create,createPipelineLayout:create,
    createRenderPipelineAsync:asynchronous,createComputePipelineAsync:asynchronous,
    createRenderPipeline:d=>create({sync:true})};
  const programs=gpuPrograms(device,{limit:2});
  const bank=scenePipelines(device,max,chars);
  const visit=()=>bank.attach(programs,(kind,hit)=>probes.push([kind,hit]));
  return {programs,bank,calls,probes,visit,block:()=>next=Promise.withResolvers()};
}
function setup(lease,{code='A',binding=0,auto=false,hints=false}={}){
  const {programs:p}=lease;
  const module=p.createShaderModule(hints?{code,compilationHints:[]}:{code});
  const layout=auto?'auto':lease.createPipelineLayout({bindGroupLayouts:[
    lease.createBindGroupLayout({entries:[{binding,visibility:3,buffer:{}}]})
  ]});
  const draw={layout,vertex:{module,entryPoint:'vx',buffers:[]},fragment:{module,entryPoint:'fx',
    targets:[{format:'rgba8unorm',writeMask:15}],constants:{value:0}},
    multisample:{count:4},depthStencil:{format:'depth32float',depthCompare:'less',depthWriteEnabled:true}};
  return {p,module,layout,draw};
}
async function request(lease,options={},alter=()=>{}){
  const {p,draw}=setup(lease,options);
  alter(draw);
  return p.createRenderPipelineAsync(draw);
}
async function publish(lab,options,alter){
  const lease=lab.visit();
  try{const p=await request(lease,options,alter);lease.commit();return p;}
  finally{lease.release();}
}
{
  const l=lab();
  const a=await publish(l);
  const changedOrder=await publish(l,{},d=>{
    d.vertex={buffers:[],entryPoint:'vx',module:d.vertex.module};
  });
  assert.equal(a,changedOrder);
  for(const alter of [
    d=>d.fragment.entryPoint='other',d=>d.vertex.entryPoint='other',
    d=>d.multisample.count=1,d=>d.fragment.targets[0].writeMask=14,
    d=>d.vertex.buffers.push({arrayStride:4,attributes:[]}),
    d=>d.fragment.constants.value=-0,d=>d.fragment.constants.value=1,
    d=>d.fragment.targets[0].format='bgra8unorm',d=>d.depthStencil.depthCompare='greater',
    d=>d.primitive={cullMode:'front'},d=>d.depthStencil.depthBias=1,
    d=>d.fragment.constants={z:0},d=>d.label='diagnostic'
  ]){
    const other=await publish(l,{},alter);
    assert.notEqual(other,a);assert.equal(other,await publish(l,{},alter));
  }
  for(const different of [{code:'B'},{binding:1},{auto:true}]){
    const other=await publish(l,different);
    assert.notEqual(a,other);assert.equal(other,await publish(l,different));
  }
  assert.equal(await publish(l),a);
  const count=l.calls.length;
  for(let i=0;i<2;i++){
    const lease=l.visit(),{p,draw,module}=setup(lease);
    const kernel=await p.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'kernel'}});
    assert.notEqual(kernel,a);
    const fresh=await p.createRenderPipelineAsync({...draw,fragment:{...draw.fragment,module:p.createShaderModule({code:'A'})}});
    assert.notEqual(fresh,a);
    assert.notEqual(await p.createRenderPipelineAsync({...draw,layout:{}}),a);
    assert.ok(p.createRenderPipeline(draw).sync);
    lease.commit();lease.release();
    assert.notEqual(await publish(l,{hints:true}),a);
    assert.notEqual(await publish(l,{},d=>d.fragment.constants.value=NaN),a);
    assert.notEqual(await publish(l,{},d=>Object.defineProperty(d,'unknown',{value:true})),a);
    assert.notEqual(await publish(l,{},d=>d.vertex.buffers=Array(1)),a);
  }
  assert.equal(l.calls.length-count,13);
  assert.equal(l.bank.report().computeHits,1);
  assert.equal(l.probes.filter(([,hit])=>hit).length,l.bank.report().hits);
  assert.equal(l.programs.report().peakUses,2);
  assert.ok(l.programs.report().rotations>0);
}
{
  // An orphan, a completed unpublished request and a rejected request
  // must each leave the next selection independent of the old one.
  const l=lab(),x=l.visit(),orphan=l.block(),wait=request(x);
  x.release();
  const visible=await publish(l);
  assert.equal(l.calls.length,2);
  orphan.reject(Error('obsolete'));await assert.rejects(wait,/obsolete/);
  assert.equal(visible,await publish(l));
  const hidden=l.visit(),unpublished=await request(hidden,{code:'B'});
  hidden.release();hidden.commit();
  assert.notEqual(await publish(l,{code:'B'}),unpublished);
  const failed=l.block(),rejected=publish(l,{code:'error'});
  failed.reject(Error('driver'));await assert.rejects(rejected,/driver/);
  await publish(l,{code:'error'});
  assert.equal(l.calls.length,6);
  const late=l.visit(),gate=l.block(),after=request(late,{code:'late'});
  late.release();gate.resolve({id:939});await after;
  assert.notEqual((await publish(l,{code:'late'})).id,939);
  l.bank.close();l.programs.close();
  assert.equal(x.programs.closed,true);
  assert.equal(l.bank.report().entries,0);assert.equal(l.bank.report().units,0);
  assert.throws(()=>x.programs.createRenderPipelineAsync({}),/Inactive/);
  const next=lab();assert.notEqual(visible,await publish(next));
}
{
  const l=lab(2);
  const a=await publish(l),b=await publish(l,{code:'B'});
  assert.equal(await publish(l),a);await publish(l,{code:'C'});
  assert.equal(l.bank.report().entries,2);assert.equal(l.bank.report().evicted,1);
  assert.equal(await publish(l),a);assert.notEqual(await publish(l,{code:'B'}),b);
  l.bank.trim();
  assert.equal(l.bank.report().sources,0);assert.equal(l.bank.report().units,0);
  const small=lab(4,8);
  const s=await publish(small);assert.notEqual(await publish(small),s);
  assert.equal(small.bank.report().entries,0);
  const busy=lab(4,1200);
  for(let i=0;i<10;i++){
    await publish(busy,{code:'x'.repeat(100)+i});
    assert.ok(busy.bank.report().units<=1200);
  }
  assert.ok(busy.bank.report().evicted>0);
}
{
  // Charge source once per visit, but bound the sum of different keys.
  const size=lab();
  await publish(size,{code:'L'.repeat(300)});
  const limit=size.bank.report().units;
  const bounded=lab(8,limit),lease=bounded.visit();
  const a=await request(lease,{code:'L'.repeat(300)});
  const b=await request(lease,{code:'M'.repeat(300)});
  assert.notEqual(a,b);
  assert.equal(bounded.bank.report().entries,0);
  lease.commit();lease.release();
  assert.equal(bounded.bank.report().units,limit);
  assert.equal(bounded.bank.report().evicted,0);
  assert.equal(await publish(bounded,{code:'L'.repeat(300)}),a);
}
console.log('published pipeline keys, admission, live ownership and bounded LRU passed');
