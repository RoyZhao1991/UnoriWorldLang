import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {digest} from './scatter-beam.mjs';

const source=new URL('./equation-switch.wl',import.meta.url);
const lanes=257,steps=12,slots=6;

// The crank is monotone on [-1, 1]. Use a bracket, no derivatives or Newton.
function reference(index,frame){
  const u=(index-128)/128,mode=(index+frame)%4;
  const n=mode%2===1?5:3,k=[.125,.5,1][(index*2+frame)%3];
  const f=x=>x+k*x**n-(1+k)*u,df=x=>1+n*k*x**(n-1);
  let lo=-1,hi=1;
  for(let i=0;i<55;i++){
    const x=(lo+hi)/2;
    if(f(x)<0)lo=x;else hi=x;
  }
  // Rows of A and the offset in A*q + offset = [u,k].
  const [a,b,c,d,e,g]=[
    [2,1,1,2,0,0],[1,2,3,-1,0,0],[2,0,0,2,1,-2],[2,1,1,-2,0,0]
  ][mode];
  const det=a*d-b*c,rx=u-e,ry=k-g;
  const residual=(x,y)=>[a*x+b*y-rx,c*x+d*y-ry];
  const point=[(d*rx-b*ry)/det,(a*ry-c*rx)/det];
  return {u,k,n,mode,f,df,root:(lo+hi)/2,det,jac:[a,c,b,d],residual,point};
}

function check(row,r,max,location){
  const {u,mode,f,df,root,det,jac,residual,point}=r;
  function verify(name,got,expected,tolerance=0){
    const err=Math.abs(got-expected);
    if(!(err<=tolerance))assert.fail(location+' '+name+' '+got+' vs '+expected+' +/- '+tolerance);
    if(tolerance>0)max[name]=Math.max(max[name]??0,err);
  }
  const [[x,tangent,error,status],[value,dx,direct,branch],pair,columns,
    [p,q,d,code],[v,gradient,ex,ey]]=row;
  verify('directRoot',branch,Math.sqrt(r.k),2e-7);
  verify('status',status,0);
  verify('point',x,root,1e-6);
  verify('residual',error,0,5e-7);
  verify('equation',f(x),0,1e-6);
  verify('signedResidual',error,f(x),4e-7);
  verify('tangent',tangent,df(x),1.5e-6);
  verify('jetValue',value,f(u),4e-7);
  verify('direct',direct,f(u),4e-7);
  verify('jetDx',dx,df(u),1.5e-6);
  verify('pairedStatus',code,0);
  verify('determinant',d,det);
  const initial=residual(r.k,u),final=residual(p,q);
  for(let j=0;j<4;j++){
    verify('pairedValue',pair[j],initial[j%2]);
    verify('jacobian',columns[j],jac[j]);
  }
  for(let j=0;j<2;j++){
    verify('pairPoint',[p,q][j],point[j],1e-6);
    verify('pairEquation',final[j],0,2e-6);
    verify('pairResidual',[ex,ey][j],0,2e-6);
    verify('pairSignedResidual',[ex,ey][j],final[j],4e-7);
  }
  verify('signedRoot',v,mode+1,5e-7);
  verify('signedDx',gradient,(mode%2===1?1:-1)/(2*(mode+1)),1e-7);
}

// A valid output alone cannot distinguish a guarded square root from an
// eager select that happens to discard a NaN. Inspect both generated paths.
function guardedRoots(c){
  let count=0,joins=0;
  function walk(x){
    if(Array.isArray(x))return x.reduce((sum,v)=>sum+walk(v),0);
    if(!x?.o)return 0;
    if(x.op==='f32.sqrt'){count++;return 1;}
    if(x.o==='if'){
      const a=walk(x.th),b=walk(x.el);
      if(a===1&&b===1)joins++;
      return a+b+walk(x.c);
    }
    return Object.values(x).reduce((s,v)=>s+(Array.isArray(v)||v?.o?walk(v):0),0);
  }
  for(const f of c.ir.funcs)
    if(f.name==='tick'||f.name.startsWith('equation-switch.'))walk(f.body);
  assert.equal(count,4);
  assert.equal(joins,2);
  return joins;
}

test('WebGPU switched equations preserve bool joins, inactive domains, Jacobian columns and both root types',async t=>{
  const c=compile(source.pathname,{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  assert.deepEqual(c.report.equations.map(e=>[e.name,e.branches,e.strategy]),
    [['crank',1,'newton'],['balance',3,'affine'],['signedRoot',1,'newton']]);
  const guarded={wasm:guardedRoots(c),wasmNoOpt:guardedRoots(compile(source.pathname,{portable:true,opt:false}))};
  const wgsl=c.meta.compute.jobs[0].code;
  const functions=wgsl.match(/^fn [^\n]*_signedRoot(?:_eval)?\(.*?\n}/gms)??[];
  assert.equal(functions.length,2);
  for(const fn of functions){
    assert.doesNotMatch(fn,/\bselect\s*\(/);
    assert.match(fn,/\bif\s*\([^{}]+\)\s*\{[^{}]*sqrt\([^{}]*\}\s*else\s*\{[^{}]*sqrt\(/);
  }
  guarded.wgsl=functions.length;
  const p=instantiate(c);p.init();
  const {api}=ports(p),run=await harness(t);
  await run(source,async(page,read)=>{
    const info=await page.ev('({...wl.renderer.info,userAgent:navigator.userAgent})');
    assert.equal(info.fallback,false);
    const seen=new Set();
    const report={utc:new Date().toISOString(),source:digest(readFileSync(source)),wgsl:digest(wgsl),
      guarded,info,lanes,steps,wasm:{},gpu:{},maxDelta:0};
    for(let frame=0;frame<steps;frame++){
      await page.ev('wl.world.compute.tick(1/60);0');
      const data=await read('results');
      assert.equal(data.length,lanes*slots*4);
      for(let i=0;i<lanes;i++){
        const r=reference(i,frame);
        const wasm=[],gpu=[];
        for(let j=0;j<slots;j++){
          const index=i+j*lanes;
          api.write({index,frame});p.tick();
          wasm.push(api.read().fields);
          gpu.push(data.slice(index*4,index*4+4));
        }
        const where='step '+frame+' lane '+i;
        check(wasm,r,report.wasm,'Wasm '+where);
        check(gpu,r,report.gpu,'GPU '+where);
        seen.add([r.u,r.k,r.mode].join('/'));
        for(let j=0;j<slots;j++)for(let a=0;a<4;a++){
          const difference=Math.abs(wasm[j][a]-gpu[j][a]);
          if(difference>report.maxDelta){
            report.maxDelta=difference;
            report.maxAt={frame,lane:i,slot:j,component:a,wasm:wasm[j][a],gpu:gpu[j][a]};
          }
        }
      }
    }
    assert.equal(seen.size,257*3*4);
    report.cases=seen.size;
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify(report));
    if(process.env.WL_EQUATION_SWITCH_REPORT)
      writeFileSync(process.env.WL_EQUATION_SWITCH_REPORT,JSON.stringify(report,null,2)+'\n');
  });
});
