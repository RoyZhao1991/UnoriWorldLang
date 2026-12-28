import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {parse} from '../src/parser.mjs';
import {Diags} from '../src/diag.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';
import {sizes,targets,screenRay} from './pick-engines-peers.mjs';

export const digest=v=>createHash('sha256').update(v).digest('hex');
const entry=join(ROOT,'acceptance','09','09.01.wl');
const source=readFileSync(entry,'utf8');
export const engines=['world','three','babylon'];
export const orders=[[0,1,2],[1,2,0],[2,0,1],[2,1,0],[0,2,1],[1,0,2]].map(row=>row.map(i=>engines[i]));
export const warm=60,count=120;
export const points=Array.from({length:warm+count},(_,j)=>{
  const x=(421*j)%1024-512, y=(277*j)%1024-512;
  // Exact dyadic input. Include misses as well as hits away from the centre.
  const [u,v]=[[.375,.375],[.125,-.125],[-.125,-.25],[0,.125],[0,0]][j%5];
  return [(x+u)/512,(y+v)/512];
});
export const controls=[[0,0],[1/512,0],[511/512,511/512],[510/512,511/512],
  [-1,-1],[-1,511/512],[1,1],[0,-1],[.375/512,.375/512],[0,0]];
export const checks=overlap=>overlap?controls:[...controls,...points];

// Independent double precision plane intersections and affine coordinates.
// The grid has mutually disjoint bounding squares. Only two extra triangles
// can overlap those squares in the control. Never use this shortcut on GPU.
export function expected([x,y],overlap){
  const result=[];
  function inspect(id,cx,cy,z){
    const dx=x*(512-z)-cx,dy=y*(512-z)-cy;
    const v=(dy+.45)/.9,u=(dx+.45)/.9-v/2;
    const t=(512-z)*Math.hypot(x,y,1);
    if(u>=0&&v>=0&&u+v<=1&&t>=.1&&t<=2048)result.push([id,t,u,v]);
  }
  const a=Math.round(x*512),b=Math.round(y*512),i=(b+512)*1024+a+512;
  if(a>=-512&&a<512&&b>=-512&&b<512&&(!overlap||i<1048574))inspect(i,a,b,0);
  if(overlap){
    inspect(1048575,0,0,0);
    inspect(1048574,.9375,0,32);
  }
  return result.sort((a,b)=>a[1]-b[1]||a[0]-b[0])[0]??[-1,0,0,0];
}

export function verifyHit(hit,point,overlap){
  const ref=expected(point,overlap),msg=JSON.stringify({point,overlap,hit,ref});
  assert.ok(Array.isArray(hit)&&hit.length===4&&hit.every(Number.isFinite),msg);
  if(ref[0]<0)assert.deepEqual(hit,ref,msg);
  else{
    assert.equal(hit[0],ref[0],msg);
    for(const i of [1,2,3])assert.ok(Math.abs(hit[i]-ref[i])<=(i===1?.00025:.0002),msg);
  }
}

function centerDigest(overlap){
  const a=new Float32Array(4*sizes.centers);
  for(let i=0;i<sizes.centers;i++){
    a[4*i]=i%1024-512;a[4*i+1]=Math.floor(i/1024)-512;a[4*i+3]=1;
  }
  if(overlap)a.set([.9375,0,32,1,0,0,0,1],a.length-8);
  return digest(a);
}

// Select declarations by AST spans, never edit emitted shader text. A WL tick
// with cloud would also run a million-particle animation unrelated to picking.
export function workload(overlap){
  const d=new Diags(),decls=parse(source,0,d),edits=[];
  assert.deepEqual(d.errors,[]);
  for(const {k,name,sp:[,start,end]} of decls){
    if(k==='cloud')edits.push([start,end,'']);
    if(overlap&&k==='compute'){
      if(name==='seed')edits.push([start,end,`compute seed(i) start -> centers {
  if i==1048575{return vec4(0.0,0.0,0.0,1.0)}
  if i==1048574{return vec4(0.9375,0.0,32.0,1.0)}
  return vec4(f32(i%1024)-512.0,f32(i/1024)-512.0,0.0,1.0)
}`]);
      if(name==='reduce3')edits.push([start,end,`compute reduce3(i) tick -> winner{
  var h=s.miss()
  for j in 0..32{h=s.nearest(h,batches[31-j])}
  return h
}`]);
    }
  }
  assert.equal(edits.length,overlap?3:1);
  return edits.reverse().reduce((s,[a,b,text])=>s.slice(0,a)+text+s.slice(b),source);
}

export function build(){
  const options={portable:true,verify:validate};
  const original=compile(entry,options);
  assert.ok(original.proof.ok&&original.meta.compute.jobs.length===5);
  const pages={},builds={program:digest(source),points:digest(JSON.stringify([points,controls]))};
  for(const overlap of [false,true]){
    const key=overlap?'overlap':'grid',code=workload(overlap);
    const c=compile(entry,{...options,readFile:overlay({[entry]:code})}),plan=c.meta.compute;
    assert.ok(c.proof.ok&&!c.meta.cloud);
    assert.deepEqual(plan.buffers.map(b=>[b.name,b.count,b.width]),Object.entries(sizes).map(([k,n])=>[k,n,4]));
    assert.deepEqual(plan.jobs.map(j=>j.target),['centers',...targets]);
    assert.deepEqual(plan.jobs.map(j=>j.rate),['start','tick','tick','tick','tick']);
    assert.deepEqual(plan.readbacks.map(r=>[r.rate,r.source,r.words]),[['tick','winner',4]]);
    for(const [i,job] of plan.jobs.entries()){
      assert.match(job.code,/@workgroup_size\(64\)/);
      if(!overlap||i!==0&&i!==4)assert.deepEqual(job,original.meta.compute.jobs[i]);
    }
    const p=instantiate(c);p.init();
    const {api}=ports(p),i=plan.buffers[0].addr>>2;
    for(const cursor of checks(overlap)){
      api.write({cursor});p.tick();
      assert.deepEqual(Array.from(p.f32.subarray(i,i+4)),screenRay(cursor),'ray '+cursor);
    }
    const html=pages[key]=webPage(c);
    builds[key]={page:digest(html),wl:digest(code),wasm:digest(c.wasm),centers:centerDigest(overlap),
      kernels:plan.jobs.map(j=>digest(j.code)),storageBytes:plan.buffers.reduce((n,b)=>n+b.count*b.width*4*(b.immutable?1:2),16)};
  }
  return {pages,builds};
}
