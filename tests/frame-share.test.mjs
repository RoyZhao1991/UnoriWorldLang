import test from 'node:test';
import assert from 'node:assert/strict';
import {build,mem,src,VIEW} from './util.mjs';
import {check} from '../src/check.mjs';
import {Diags} from '../src/diag.mjs';
import {frameProjection} from '../src/frame-projection.mjs';
import {createCompute} from '../runtime/compute.js';

const program=`
storage sensor:[f32;299]
storage field:[vec2;299]
storage result:[vec4;299]
storage route:[f32;299]
compute basis(i) frame -> field {let x=sensor[i]; return vec2(x,sin(x))}
compute shade(i) frame -> result {let q=field[i];return vec4(q,sin(q.x),sin(q.y))}
compute trail(i) frame -> route {return result[i].z+result[i].w}
`;
const compile=(s=program,options={})=>build(s,{frameShare:true,...options});
const joined=c=>c.meta.frameRanges?.[0]?.joined;

test('frame sharing preserves the public plan, row guard and unproven evaluation',()=>{
  const separate=compile(program,{frameShare:false});
  for(const op of ['sin','cos','log','exp','sqrt']){
    const src=program.replaceAll('sin(',op+'(');
    const c=compile(src),code=joined(c);
    assert.deepEqual(c.meta.compute,(op==='sin'?separate:compile(src,{frameShare:false})).meta.compute);
    assert.deepEqual(c.report.frameMath[0].shared,{op,with:1,eliminated:1});
    assert.match(code,/@binding\(3\) var<storage,read_write> wl_next:array<vec4f>/);
    assert.match(code,/var<private> wl_forward:vec2f/);
    assert.match(code,/id\.x<299u.*dst\[id\.x\]=wl_forward;wl_next\[id\.x\]=/);
    assert.doesNotMatch(code,/wl_(recall|remember|known)/);
    assert.match(code,/wl_forward\.y/);
    assert.equal(code.split(op+'(').length-1,2);
    assert.ok(code.includes(op+'(v_q.y)'));
  }
  assert.equal(joined(separate),undefined);
  for(const options of [{frameRanges:false},{frameReuse:false},{opt:false}])
    assert.equal(joined(compile(program,options)),undefined);
});

test('typed projections follow immutable aliases and swapped channels by expression identity',()=>{
  const source=program
    .replace('return vec2(x,sin(x))','let alias=x;let y=sin(alias);let both=vec2(x,y);return both.yx')
    .replace('let q=field[i];return vec4(q,sin(q.x),sin(q.y))',
      'let swapped=field[i].yx;let z=swapped.x;return vec4(swapped,sin(z),sin(swapped.y))');
  const d=new Diags();
  const {kernels:[a,b]}=check(mem,src(source+VIEW).readFile,d,{},[]);
  assert.deepEqual(d.errors,[]);
  const args=b.fn.body.body.at(-1).e.args;
  const result=frameProjection(a,b);
  assert.equal(result.size,1);
  assert.deepEqual(result.get(args[1]),{op:'sin',component:'x'});
  const other=check(mem,src(source+VIEW).readFile,new Diags(),{},[]).kernels[1];
  assert.equal(frameProjection(a,other).size,0); // same spelling, separate storage symbol
  assert.match(joined(compile(source)),/wl_forward\.x/);
  const repeat=compile(program.replace('sin(q.y)','sin(q.x)'));
  assert.deepEqual(repeat.report.frameMath[0].shared,{op:'sin',with:1,eliminated:2});
  assert.equal(joined(repeat).split('sin(').length-1,1);
  const wide=program.replace('field:[vec2','field:[vec4')
    .replace('vec2(x,sin(x))','vec4(0.0,x,sin(x),cos(x))')
    .replace('vec4(q,sin(q.x),sin(q.y))','vec4(q.xy,sin(q.y),cos(q.y))');
  const c=compile(wide);
  assert.equal(c.report.frameMath[0].shared.eliminated,2);
  assert.match(joined(c),/wl_forward\.z, wl_forward\.w/);
});

test('disjoint pairs only, no invented reuse through names or shared helpers',()=>{
  const four=program.replace('route:[f32','route:[vec2')
    .replace('return result[i].z+result[i].w','let v=result[i].z;return vec2(v,cos(v))')+
    'storage tail:[f32;299]\ncompute final(i) frame -> tail {return cos(route[i].x)}';
  assert.deepEqual(compile(four).report.frameMath.map(p=>p.shared?.with),[1,undefined,3,undefined]);
  const named=program.replaceAll('sin(','wl_recall(');
  for(const body of ['x*x','sin(x)']){
    const c=compile(named+'fn wl_recall(x:f32)->f32{return '+body+'}');
    assert.equal(joined(c),undefined);
    assert.equal(c.report.frameMath[0].shared,undefined);
  }
});

test('the second destination must fit the stage storage binding budget',()=>{
  const inputs=n=>Array.from({length:n-1},(_,i)=>'extra'+i);
  function source(n){
    return inputs(n).map(x=>'storage '+x+':[f32;299]').join('\n')+
      program.replace('field:[vec2','field:[vec4')
        .replace('vec2(x,sin(x))','vec4(x,sin(x),0.0,'+inputs(n).map(x=>x+'[i]').join('+')+')')
        .replace('vec4(q,sin','vec4(q.xy,sin');
  }
  assert.match(joined(compile(source(6))),/@binding\(8\) var<storage,read_write> wl_next/);
  assert.equal(joined(compile(source(7))),undefined);
});

test('domain, dependency, writer, type and clock mismatches retain separate jobs',()=>{
  const cases=[
    program.replaceAll('299','127'),
    program.replace('vec4;299','vec4;257'),
    program.replace('compute shade','storage other:[i32;299]\ncompute gap(i) manual -> other {return i}\ncompute shade'),
    program.replace('field[i]','field[i+1]'),
    program.replace('sensor[i]','sensor[i-1]'),
    program.replace('sensor[i]','sensor[i]+field[i].x'),
    program.replace('sensor[i]','sensor[i]+result[i].x'),
    program.replace('basis(i)','basis(i,step,dt)'),
    program.replace('shade(i)','shade(i,step,dt)'),
    program.replace('sin(q.x)','sin(sensor[i])'),
    program.replace('vec2(x,sin(x))','sin(vec2(x,x))'),
    program.replace('sin(x)','cos(x)'),
    program.replace('sin(q.x)','sin(-q.x)'),
    program.replace('sin(q.x)','sin(q.x+0.0)'),
    program.replace('sin(x)','sin(x+0.0)'),
    program.replace('let x=sensor[i]','let a=sensor[i]; let x=a*a-1.000000238418579'),
    program.replace('vec2(x,sin(x))','vec2(x,sin(x)*0.5)'),
    program.replace('let x=sensor[i]','var x=sensor[i];x=x+1.0'),
    program.replace('let q=field[i]','let q=if field[i].x>0.0 {field[i]} else {field[i].yx}'),
    program.replace('sin(q.y)','if q.y>0.0 {q.y} else {q.x}'),
    program+'compute overwrite(i) manual -> result {return vec4(0.0)}',
    program+'compute overwrite(i) manual -> field {return vec2(0.0)}'
  ];
  for(const src of cases){
    const c=compile(src);
    assert.equal(joined(c),undefined,src);
    assert.ok(c.report.frameMath.every(p=>!p.shared),src);
  }
});

// Execute deterministic host counterparts at queue.submit, using only the
// storage views actually bound. This checks scheduling, not WGSL arithmetic.
function recorder(t,alignment){
  for(const [k,value] of Object.entries({GPUShaderStage:{COMPUTE:4},GPUMapMode:{READ:1},
    GPUBufferUsage:{STORAGE:1,COPY_SRC:2,COPY_DST:4,MAP_READ:8,UNIFORM:16}})){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{configurable:true,value});
    t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k];});
  }
  const runs=[],modules=[],layouts=[];
  const device={
    limits:{maxStorageBufferBindingSize:65536,minStorageBufferOffsetAlignment:alignment},
    queue:{
      writeBuffer(b,offset,a){b.data.set(a,offset/4);},
      submit(commands){
        if(device.reject)throw Error('refused');
        for(const cmd of commands)for(const action of cmd)action();
      }
    },
    createBuffer({size,label}){
      const data=new Float32Array(size/4);
      return {label,data,async mapAsync(){},getMappedRange:()=>data.buffer,unmap(){},destroy(){}};
    },
    createShaderModule(d){modules.push(d);return d;},
    createBindGroupLayout({entries}){layouts.push(entries.map(e=>e.buffer.type));return entries;},
    createPipelineLayout:({bindGroupLayouts})=>bindGroupLayouts[0],
    async createComputePipelineAsync({label,layout,compute}){
      return {label,getBindGroupLayout:()=>layout,paired:compute.module.code.includes('wl_next:array')};
    },
    createBindGroup({entries,layout}){
      assert.deepEqual(entries.map(e=>e.binding),layout.map(e=>e.binding));
      return entries.map(({resource:{buffer,offset=0}})=>{
        assert.equal(offset%alignment,0);
        return buffer.data.subarray(offset/4);
      });
    },
    createCommandEncoder(){
      const commands=[];
      let pipe,views;
      return {finish:()=>commands,copyBufferToBuffer(a,x,b,y,n){
        commands.push(()=>b.data.set(a.data.subarray(x/4,(x+n)/4),y/4));
      },beginComputePass:()=>({
        setPipeline(p){pipe=p;},setBindGroup(_,v){views=v;},end(){},
        dispatchWorkgroups(n){
          const {label,paired}=pipe,[to,input,other]=views;
          runs.push([label,n,...views.map(v=>v.byteOffset)]);
          const f=Math.fround;
          commands.push(()=>{
            for(let i=0;i<Math.min(n*64,299);i++){
              if(label==='trail'){to[i]=input[4*i+2]+input[4*i+3];continue;}
              if(label==='basis'){
                to[2*i]=input[i];to[2*i+1]=f(Math.sin(input[i]));
                if(!paired)continue;
              }else assert.equal(label,'shade');
              const source=paired?to:input,dest=paired?other:to;
              const x=source[2*i],y=source[2*i+1];
              dest.set([x,y,f(Math.sin(x)),f(Math.sin(y))],4*i);
            }
          });
        }
      })};
    }
  };
  return {device,modules,layouts,runs};
}

async function setup(t,alignment=256){
  const r=recorder(t,alignment);
  const start=async frameShare=>{
    const {meta:m}=compile(program,{frameShare});
    const g=await createCompute(r.device,m.compute,null,false,m.clockFree,m.frameReuse,m.frameRanges);
    t.after(g.destroy);
    return g;
  };
  const g=await start(true);
  assert.deepEqual(r.modules.map(x=>x.label),['basis','trail']);
  assert.equal(r.modules[0].code,joined(compile()));
  assert.deepEqual(r.layouts[0],['storage','read-only-storage','storage']);
  const old=await start(false);
  function write(...args){g.write(...args);old.write(...args);}
  write('sensor',Float32Array.from({length:299},(_,i)=>i===123?-0:(i-57)/43));
  async function step(base=0,n=5){
    r.runs.length=0;
    g.frame(.01);
    assert.deepEqual(r.runs,n?[['basis',n,8*base,4*base,16*base],['trail',n,4*base,16*base]]:[]);
    old.frame(.01);
    assert.deepEqual(await g.snapshot(),await old.snapshot());
  }
  return {...r,g,old,write,step};
}

test('partial updates rebase both destinations by their own strides, including consumers and a truncated tail',async t=>{
  const {g,write,step}=await setup(t);
  await step();await step(0,0);
  assert.ok(Object.is((await g.read('field',123,1))[0],-0));
  write('sensor',[1.25],144);await step(128,1);
  assert.deepEqual(['field','result','route'].map(x=>g.revision(x)),[2,2,2]);
  write('sensor',[5.25],93);write('sensor',[-2.75],201);await step(64,3);
  write('sensor',[4.5],298);await step();
  write('field',[1,2],82);await step();
  write('result',[7,6,5,4],231);await step();
  await step(0,0);
});

test('restore, rejected submit and escaped destination invalidate retained rows',async t=>{
  const {g,old,device,write,step}=await setup(t);
  await step();
  const saved=await old.snapshot();
  write('sensor',[6],25);await step(0,1);
  old.restore(saved);g.restore(saved);await step();
  write('sensor',[-4],146);device.reject=true;
  for(const a of [g,old])assert.throws(()=>a.frame(.01),/refused/);
  device.reject=false;write('sensor',[8],219);await step();
  const raw=[g,old].map(a=>a.buffer('result'));
  await step();
  for(const b of raw)b.data[82]=100;
  await step();
});

test('a device with stricter binding alignment recomputes the prefix',async t=>{
  const {write,step}=await setup(t,512);
  await step();write('sensor',[7],169);await step(0,3);
});
