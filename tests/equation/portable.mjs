// Cross-check the same WL equations in Wasm and WGSL. References below use
// closed forms and analytic derivatives in binary64, never a Newton loop.
// --cpu runs the Wasm checks. --measure [new-file] reads actual WebGPU
// words. --audit file checks them against a fresh CPU run without a GPU.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {ROOT} from '../util.mjs';
import {digest,openPages} from '../scatter-beam.mjs';

const mode=process.argv[2]??'--cpu',path=process.argv[3];
assert.ok(['--cpu','--measure','--audit'].includes(mode),'portable.mjs --cpu | --measure [new-file] | --audit file');
if(mode==='--audit')assert.ok(path,'supply a saved measurement');
const f=Math.fround,eps=f(2e-6),cases=[];
const enumNames=['mixture','linkage','spring','signal'];
function add(id,initial,coefficients,target,status=0){
 const request=[...initial,id,eps].map(f),params=coefficients.map(f);
 assert.equal(request.length,4);
 assert.equal(params.length,4);
 cases.push({request,params,target,status});
}
// Both determinant signs. Deliberately non-symmetric to detect transposition.
for(let i=0;i<16;i++){
 const [a,b]=i%2?[.75,.25]:[.25,.75];
 const mass=4+i/2,total=(i%5+2)*mass/8;
 add(0,[-1,1],[a,b,mass,total],[(b*mass-total)/(b-a),(total-a*mass)/(b-a)]);
}
// Sixteen reach targets, both elbows. Use the cosine rule on the actual
// rounded input, not the angles from which the test data were composed.
for(let i=0;i<16;i++){
 const a=1+i%4/8,b=.75+i%3/8,angle=.75+i/16,axis=(i-8)/12;
 const radius=Math.sqrt(a*a+b*b+2*a*b*Math.cos(angle));
 const x=f(radius*Math.cos(axis)),y=f(radius*Math.sin(axis));
 for(const sign of [-1,1]){
  const elbow=sign*Math.acos((x*x+y*y-a*a-b*b)/(2*a*b));
  const shoulder=Math.atan2(y,x)-Math.atan2(b*Math.sin(elbow),a+b*Math.cos(elbow));
  add(1,[f(axis-sign*.4),sign*1.1],[a,b,x,y],[shoulder,elbow]);
 }
}
// 2 cos(3 theta) = u^3 - 3u. Three explicit starting basins for each
// load test local inversion; a single call is not a global root enumerator.
for(let i=0;i<16;i++){
 const level=(2*i-15)/10,center=i%3-1,scale=2**(i%3-1);
 const theta=Math.acos(f(level)/2)/3;
 const roots=[0,1,2].map(j=>center+scale*2*Math.cos(theta+j*(2*Math.PI/3))).sort((a,b)=>a-b);
 for(const [j,u] of [-2,0,2].entries())add(2,[center+scale*u,0],[center,scale,3,level],[roots[j],0]);
}
for(let i=0;i<12;i++){
 const height=.5+i%2*.25,power=2+i%3/4,level=f(power/Math.hypot(.75+i*.125,height));
 const offset=Math.sqrt((power/level)**2-height*height);
 for(const sign of [-1,1])add(3,[sign*(.875+i*.125),0],[height,power,level,0],[sign*offset,0]);
}
// An inconsistent linear system, a straight arm and three zero-slope
// scalar probes. All start away from a solution. Exact non-singular
// starting points below must instead succeed with zero updates.
add(0,[0,0],[.5,.5,4,3],null,2);
add(0,[1,2],[.25,.25,2,1],null,2);
add(1,[0,0],[1,1,1,.5],null,2);
for(const x of [-1,1])add(2,[x,0],[0,1,3,0],null,2);
add(3,[0,0],[.5,2,1,0],null,2);
add(0,[1,3],[.25,.75,4,2.5],[1,3]);
add(2,[0,0],[0,1,3,0],[0,0]);
assert.equal(cases.length,128);

// Layout mirrors portable.wl: residual, first column, second column,
// followed by the determinant (the scalar derivative for one variable).
function reference(id,[x,y],[a,b,c,d]){
 switch(id){
  case 0:return [x+y-c,a*x+b*y-d,1,a,1,b,b-a];
  case 1:{
   const right=b*Math.cos(x+y),up=b*Math.sin(x+y);
   const X=a*Math.cos(x)+right,Y=a*Math.sin(x)+up;
   return [X-c,Y-d,-Y,X,-up,right,a*b*Math.sin(y)];
  }
  case 2:{
   const u=(x-a)/b,slope=(3*u*u-c)/b;
   return [u**3-c*u-d,0,slope,0,0,0,slope];
  }
  case 3:{
   const length=Math.hypot(x,a),slope=-b*x/(length**3);
   return [b/length-c,0,slope,0,0,0,slope];
  }
  default:throw Error('unknown equation');
 }
}
const maxAbs=a=>Math.max(...a.map(x=>Math.abs(x)));
const error=(a,b)=>maxAbs(a.map((x,i)=>x-b[i]));
function verify(data){
 assert.equal(data.length,cases.length*16);
 const families=Object.fromEntries(enumNames.map(name=>[name,{roots:0,singular:0,steps:0,
  maxPoint:0,maxResidual:0,maxValue:0,maxJacobian:0,maxDet:0}]));
 const iterations={};
 for(const [i,item] of cases.entries()){
  const {request,params,target,status}=item;
  const [x,y,id,tol]=request,kind=enumNames[id],g=families[kind];
  const row=Array.from(data.subarray(i*16,i*16+16)),point=row.slice(8,10),r=row.slice(10,12);
  const [det,code,steps,pad]=row.slice(12);
  const label=kind+'['+i+'] '+JSON.stringify({request,params,target,row});
  assert.ok(row.every(Number.isFinite),label);
  assert.equal(pad,0,label);
  assert.equal(code,status,label);
  assert.ok(Number.isInteger(steps)&&steps>=0&&steps<=(id===0?1:12),label);
  const at=reference(id,[x,y],params),end=reference(id,point,params);
  const value=Math.max(error(row.slice(0,2),at),error(row.slice(6,8),at));
  const jacobian=error(row.slice(2,6),at.slice(2));
  const detError=Math.abs(det-end[6]);
  assert.ok(value<=4e-6*(1+maxAbs(at.slice(0,2))),label);
  assert.ok(jacobian<=4e-6*(1+maxAbs(at.slice(2,6))),label);
  assert.ok(detError<=4e-6*(1+Math.abs(end[6])),label);
  assert.ok(error(r,end)<=4e-6,label);
  g.maxValue=Math.max(g.maxValue,value);
  g.maxJacobian=Math.max(g.maxJacobian,jacobian);
  g.maxDet=Math.max(g.maxDet,detError);
  g.steps=Math.max(g.steps,steps);
  iterations[steps]=(iterations[steps]??0)+1;
  if(status===2){
   assert.ok(at[6]===0&&maxAbs(at.slice(0,2))>tol,label);
   assert.equal(steps,0,label);
   assert.equal(error(point,[x,y]),0,label);
   g.singular++;
   continue;
  }
  assert.ok(maxAbs(reference(id,target,params).slice(0,2))<1e-12,label);
  assert.equal(steps===0,error(target,[x,y])===0,label);
  const size=maxAbs(end.slice(0,2)),offset=error(point,target);
  assert.ok(maxAbs(r)<=tol,label);
  assert.ok(size<=tol&&offset<=tol,label);
  g.roots++;
  g.maxPoint=Math.max(g.maxPoint,offset);
  g.maxResidual=Math.max(g.maxResidual,size);
 }
 assert.deepEqual(Object.values(families).map(x=>[x.roots,x.singular]),[[17,2],[32,1],[49,2],[24,1]]);
 return {families,iterations,digest:digest(data)};
}

const file=join(ROOT,'tests/equation/portable.wl');
const c=compile(file,{portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);
assert.ok(c.proof.ok);
for(const [i,name] of enumNames.entries()){
 const plan=c.report.equations.find(eq=>eq.name===name);
 assert.equal(plan.dimension,i<2?2:1);
 assert.equal(plan.strategy,i===0?'affine':'newton');
 assert.equal(plan.updates,i===0?1:12);
}
assert.deepEqual(c.meta.compute.jobs.map(j=>[j.name,j.rate,j.target]),[['probe','tick','records']]);
const p=instantiate(c);p.init();
const api=ports(p).api,words=cases.length*16,cpu=new Float32Array(words);
for(const [i,{request,params}] of cases.entries()){
 api.write({request,params});p.tick();
 const {field,column,root,report}=api.read();
 cpu.set([...field,...column,...root,...report],i*16);
}
const input=new Float32Array([...cases.flatMap(c=>c.request),...cases.flatMap(c=>c.params)]);
const page=webPage(c);
const head={source:digest(readFileSync(file)),wasm:digest(c.wasm),page:digest(page),
 inputs:digest(input),n:cases.length,cpu:verify(cpu)};
console.log('Wasm',JSON.stringify(head.cpu));
function measure(data,adapter){
 assert.ok(adapter&&!adapter.fallback);
 const gpu=verify(data);
 let changedWords=0,stepDifferences=0,maxPoint=0,maxResidual=0,maxJacobian=0;
 for(let i=0;i<words;i++){
  const k=i%16,delta=Math.abs(cpu[i]-data[i]);
  if(delta===0)continue;
  changedWords++;
  if(k===14){stepDifferences++;continue;}
  assert.notEqual(k,13,'status mismatch');
  if(k===8||k===9)maxPoint=Math.max(maxPoint,delta);
  if(k===10||k===11)maxResidual=Math.max(maxResidual,delta);
  if((k>=2&&k<=5)||k===12)maxJacobian=Math.max(maxJacobian,delta);
 }
 assert.ok(maxPoint<=2*eps&&maxResidual<=2*eps);
 const diff={changedWords,stepDifferences,maxPoint,maxResidual,maxJacobian};
 console.log('WGSL',JSON.stringify({gpu,diff,adapter}));
 return {gpu,diff};
}
if(mode==='--measure'){
 const dispatch=async encoded=>{
  const bytes=Uint8Array.fromBase64(encoded),array=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  const gpu=wl.world.compute,half=array.length/2;
  gpu.write('requests',array.subarray(0,half));
  gpu.write('constants',array.subarray(half));
  if(await wl.step(1))throw Error('simulation step failed');
  const records=await gpu.read('records');
  return new Uint8Array(records.buffer,records.byteOffset,records.byteLength).toBase64();
 };
 await openPages(320,{portable:page},async open=>open('portable',async browser=>{
  const encoded=Buffer.from(input.buffer).toString('base64');
  const value=await browser.ev('('+dispatch+')('+JSON.stringify(encoded)+')',60000);
  const data=Uint8Array.from(Buffer.from(value,'base64'));
  const adapter=await browser.ev('wl.world.metrics().adapter');
  const report=measure(new Float32Array(data.buffer),adapter);
  if(path){
   const records=gzipSync(data).toString('base64');
   writeFileSync(path,JSON.stringify({head,adapter,...report,records},null,2)+'\n',{flag:'wx'});
  }
 }));
}else if(mode==='--audit'){
 const saved=JSON.parse(readFileSync(path));
 assert.deepEqual(saved.head,head);
 const bytes=gunzipSync(Buffer.from(saved.records,'base64'),{maxOutputLength:words*4});
 assert.equal(bytes.length,words*4);
 const report=measure(new Float32Array(bytes.buffer,bytes.byteOffset,words),saved.adapter);
 assert.deepEqual(report,{gpu:saved.gpu,diff:saved.diff});
}
