import assert from 'node:assert/strict';
import * as old from '../../../../src/mesh.mjs';
import * as next from '../../../../../authored/src/mesh.mjs';
import {createHash} from 'node:crypto';
import {rng} from '../../../util.mjs';
const digest=createHash('sha256');
const random=rng(48115);
const out={utc:new Date(),node:process.version,types:{},counts:{vertices:0,triangles:0,regions:0,levels:0}};
const mini=process.argv.includes('--mini');
const changed=fn=>{try{return {value:fn()};}catch(e){return {error:e.name,message:e.message};}};
const scan=mesh=>{
  for(const name of ['pos','nrm','uv','idx','weld']){
    const a=Float64Array.from(mesh[name]);
    digest.update(name);digest.update(Buffer.from(a.buffer));
  }
};
function probe(label,m,angle=0.4,detail=false){
  const before=structuredClone(m);
  const a=changed(()=>old.finish(m,angle)),b=changed(()=>next.finish(m,angle));
  assert.deepEqual(b,a,label);
  assert.deepEqual(m,before,label+' input');
  out.types[label]=(out.types[label]??0)+1;
  if(a.error)return;
  const value=a.value;
  scan(value);
  out.counts.vertices+=value.pos.length/3;
  out.counts.triangles+=value.idx.length/3;
  if(detail){
    const parts=old.regions(value);
    assert.deepEqual(next.regions(b.value),parts);
    for(const p of parts){
      out.counts.regions++;
      const levels=old.buildLods(p,true);
      assert.deepEqual(next.buildLods(structuredClone(p),true),levels);
      out.counts.levels+=levels.length;
      for(const level of levels){
        digest.update(Buffer.from(level.idx.buffer));
        if(level.parent)digest.update(Buffer.from(level.parent.buffer));
      }
    }
  }
  return value;
}
function square(){
  return {pos:[0,0,0,1,0,0,0,1,0,1,1,0],uv:[0,0,1,0,0,1,1,1],
    nrm:[0,0,1,-0,0,1,0,0,1,0,-0,1],idx:[0,1,2,2,1,3,2,1,0]};
}
for(const z of [Number.MIN_VALUE,2**-149,2**-30,-(2**-30),1,-1,0,-0,NaN,Infinity]){
  const v=square();v.nrm[2]=z;v.nrm[5]=z;
  const result=probe('tiny, opposite or missing',v);
  if(z&&Number.isFinite(z)){
    assert.equal(result.nrm[2],Math.sign(z));
    assert.ok(Object.is(result.nrm[3],-0));
  }
}
for(const dx of [-5.01e-6,-5e-6,-4.99e-6,-0,4.99e-6,5e-6,5.01e-6]){
  const m=square();
  m.pos.push(dx,0,0);m.nrm.push(0,0,1);m.uv.push(1,1);
  m.idx.push(4,1,2,0,1,2);
  const r=probe('quantized seam',m);
  // The last distinct chart controls this weld's position. A later
  // repeat of the first chart cannot move that shared position again.
  if(Math.round(dx*1e5)===0){
    assert.equal(r.weld[4],r.weld[0]);
    assert.ok(Object.is(r.pos[0],dx));assert.ok(Object.is(r.pos[12],dx));
  }else{
    assert.notEqual(r.weld[4],r.weld[0]);assert.equal(r.pos[0],0);
  }
}
for(const field of ['nrm','uv','idx','pos']){
  const v=square();delete v[field][2];probe('array hole',v);
}
for(const id of [-1,4,Number.MAX_SAFE_INTEGER,.5,NaN,Infinity,-0]){
  const v=square();v.idx[7]=id;
  probe('indices',v);
}
for(const [k,length] of [['idx',8],['nrm',7],['uv',3],['pos',10]]){
  const v=square();v[k].length=length;probe('incomplete',v);
}
for(const variant of ['duplicate','missing','reversed','crease','near-weld','uv','rounded','near-zero']){
  const v=square();
  v.pos.push(variant==='near-weld'?4e-6:0,-0,0);
  v.nrm.push(0,0,variant==='missing'?0:variant==='reversed'?-1:variant==='near-zero'?Number.MIN_VALUE:1);
  if(variant==='crease')v.nrm[v.nrm.length-2]=1;
  v.uv.push(variant==='uv'?.5:variant==='rounded'?1/16384:0,0);
  v.idx.push(4,1,2,0,2,1,1,2,4,0,1,4,4,4,4);
  const r=probe('seam '+variant,v);
  if(variant==='reversed'||variant==='uv'||variant==='crease')assert.equal(r.weld.length,5);
  if(variant==='duplicate'||variant==='rounded'||variant==='near-zero')assert.equal(r.weld.length,4);
}
for(let i=0;i<(mini?16:1024);i++){
  const src=square();
  for(let j=0;j<3;j++){
    src.pos.push((random()-.5)*2e-5,0,0);
    src.nrm.push(i%5===0?0:Math.floor(random()*3)-1,i%5===0?0:random(),i%5===0?0:random()-.5);
    src.uv.push(random(),random());
  }
  for(let j=0;j<24;j++)src.idx.push(Math.floor(random()*7));
  if(i%4===0)for(const key of Object.keys(src))src[key]=key==='idx'?Uint32Array.from(src[key]):Float32Array.from(src[key]);
  probe('randomized',src,random()*Math.PI);
}
for(const n of mini?[3]:[1,2,3,8,24,42,43,60]){
  const m={pos:[],nrm:[],uv:[],idx:[]};
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
    m.pos.push(i,j,0);m.nrm.push(0,0,1);m.uv.push(i/n,j/n);
    if(j&&i){
      const k=j*(n+1)+i;
      m.idx.push(k-n-2,k-n-1,k-1,k-1,k-n-1,k);
    }
  }
  const r=probe('plane',m,Math.PI,true);
  const order=[...new Set(m.idx)],ids=new Map(order.map((v,i)=>[v,i]));
  assert.deepEqual(r.weld,order);assert.deepEqual(r.idx,m.idx.map(v=>ids.get(v)));
  assert.deepEqual(r.pos,order.flatMap(i=>[i%(n+1),Math.floor(i/(n+1)),0]));
  assert.deepEqual(r.nrm,order.flatMap(()=>[0,0,1]));
  assert.equal(r.idx.length,6*n*n);
}
console.log(JSON.stringify({...out,digest:digest.digest('hex')}));
