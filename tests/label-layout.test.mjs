// node --test tests/label-layout.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {build,mem,src,rng} from './util.mjs';

const SOLVED=0,NO_SPACE=1,INVALID=2,PRECISION=3;
const program=`
use labels from "std/labels"
input a:vec4=vec4(0.0)
input b:vec4=vec4(0.0)
input c:vec4=vec4(0.0)
input d:vec4=vec4(0.0)
input w:vec4=vec4(0.0)
input x:vec4=vec4(0.0)
input y:vec4=vec4(0.0)
input z:vec4=vec4(0.0)
input count:i32=0
input lo:f32=0.0
input hi:f32=0.0
input gap:f32=0.0
input special:i32=0
input compact:bool=false
output status:i32=0
output missing:f32=0.0
output first:vec4=vec4(0.0)
output second:vec4=vec4(0.0)
output third:vec4=vec4(0.0)
output fourth:vec4=vec4(0.0)
on tick(_dt){
  var anchors=labels.Values{a:a,b:b,c:c,d:d}
  if special!=0{anchors=labels.put(anchors,0,from_bits(special))}
  let sizes=labels.Values{a:w,b:x,c:y,d:z}
  if compact{
    let r=labels.row(anchors.a,w,count,lo,hi,gap)
    status=r.status
    missing=r.missing
    first=r.centers
    second=vec4(0.0)
    third=vec4(0.0)
    fourth=vec4(0.0)
  }else{
    let r=labels.layout(anchors,sizes,count,lo,hi,gap)
    status=r.status
    missing=r.missing
    first=r.centers.a
    second=r.centers.b
    third=r.centers.c
    fourth=r.centers.d
  }
}`;
function fixture(opt=true){
  const result=build(program,{release:true,portable:true,verify:validate,opt});
  assert.deepEqual(result.diags.list,[]);
  if(opt)assert.ok(result.proof.ok);
  const p=instantiate(result);p.init();
  const {api}=ports(p);
  function parts(data){
    const arr=Array(16).fill(0);
    data.forEach((v,i)=>arr[i]=v);
    return [0,4,8,12].map(i=>arr.slice(i,i+4));
  }
  return (anchors,sizes,lo,hi,gap,options={})=>{
    const [a,b,c,d]=parts(anchors),[w,x,y,z]=parts(sizes);
    const count=anchors.length;
    api.write({a,b,c,d,w,x,y,z,count,lo,hi,gap,compact:count<=4,special:0,...options});
    p.tick();
    const {status,missing,first,second,third,fourth}=api.read();
    const all=[...first,...second,...third,...fourth];
    assert.ok(all.slice(status===SOLVED?count:0).every(v=>v===0));
    if(status!==NO_SPACE)assert.equal(missing,0);
    return {status,missing,centers:all.slice(0,count)};
  };
}

test('stable ties, variable sizes, outside anchors and exact-fit containers',()=>{
  const solve=fixture();
  assert.deepEqual(solve([],[],0,0,0),{status:SOLVED,missing:0,centers:[]});
  assert.deepEqual(solve([30,34,90],[20,20,20],0,100,4).centers,[20,44,90]);
  assert.deepEqual(solve([100,6,6],[6,2,4],-3,11,1).centers,[8,-2,2]);
  assert.deepEqual(solve([-15,0,15],[2,6,4],-10,10,0).centers,[-9,0,8]);
  assert.deepEqual(solve([3,2,1],[0,0,0],2,2,0).centers,[2,2,2]);
  assert.deepEqual(solve([0],[7],0,7,100).centers,[3.5]);
  assert.deepEqual(solve([10,12],[10,10],-1e9,1e9,0).centers,[6,16]);
  // Clipping each transformed target before pooling would bias the result.
  assert.deepEqual(solve([14,14],[10,10],0,100,0).centers,[9,19]);
  // Unused components do not participate in validation or packing.
  assert.deepEqual(solve([15],[4],0,30,0,{w:[4,-1,-1,-1]}).centers,[15]);
});

test('reports the missing span and distinguishes invalid or unrepresentable inputs',()=>{
  const solve=fixture();
  assert.deepEqual(solve([100,6,6],[6,2,4],-3,10.5,1),
    {status:NO_SPACE,missing:.5,centers:[0,0,0]});
  for(const args of [
    [[1],[2],4,0,0],[[1],[-2],0,10,0],[[1],[2],0,10,-1],
    [[1],[2],0,10,0,{count:-1}],[[1],[2],0,10,0,{count:5,compact:true}],
    [[1],[2],0,10,0,{count:17,compact:false}],
    ...[1,0x7fc00000,0x7f800000].map(special=>[[1],[2],0,10,0,{special}])
  ])assert.equal(solve(...args).status,INVALID);
  assert.equal(solve([2**30],[8],2**30,2**30+512,0).status,PRECISION);
  assert.equal(solve([1e8,1e8],[10,10],1e8,1e8+512,0).status,PRECISION);
  assert.equal(solve([0],[2],-3e38,3e38,0).status,PRECISION);
});

// Independent optimality certificate in the original coordinates. Every
// feasible layout is a convex combination of n+1 vertices, each obtained by
// putting all free space into one of the n+1 margins or gaps. The derivative
// of squared displacement towards every vertex must be nonnegative.
function certify(anchors,sizes,lo,hi,gap,centers){
  const order=anchors.map((_,i)=>i).sort((a,b)=>anchors[a]-anchors[b]||a-b);
  const tol=2e-6*Math.max(1,Math.abs(lo),Math.abs(hi));
  let edge=lo;
  for(const i of order){
    assert.ok(centers[i]-sizes[i]/2>=edge-tol);
    assert.ok(centers[i]+sizes[i]/2<=hi+tol);
    edge=centers[i]+sizes[i]/2+gap;
  }
  for(let split=0;split<=order.length;split++){
    let left=lo,right=hi;
    const vertex=[];
    for(let j=0;j<split;j++){
      const i=order[j];
      vertex[i]=left+sizes[i]/2;
      left+=sizes[i]+gap;
    }
    for(let j=order.length-1;j>=split;j--){
      const i=order[j];
      vertex[i]=right-sizes[i]/2;
      right-=sizes[i]+gap;
    }
    let slope=0,scale=1;
    for(const i of order){
      slope+=(centers[i]-anchors[i])*(vertex[i]-centers[i]);
      scale+=Math.abs(centers[i]-anchors[i])+Math.abs(vertex[i]-centers[i]);
    }
    assert.ok(slope>=-tol*scale,JSON.stringify({anchors,sizes,lo,hi,gap,centers,vertex,slope}));
  }
}
test('Wasm projections pass independent vertex tests for 1 to 16 labels with and without optimization',()=>{
  const rnd=rng(913),fast=fixture(),plain=fixture(false);
  for(let j=0;j<512;j++){
    const n=1+j%16;
    const anchors=Array.from({length:n},()=>j%5===0?17:Math.fround(rnd()*420-205));
    const sizes=anchors.map(()=>Math.fround(rnd()*10));
    const lo=-93.5,hi=142.25,gap=Math.fround(rnd()*3);
    const args=[anchors,sizes,lo,hi,gap];
    const r=fast(...args);
    assert.equal(r.status,SOLVED);
    assert.deepEqual(r,plain(...args));
    if(n<=4)assert.deepEqual(r,fast(...args,{compact:false}));
    certify(...args,r.centers);
  }
});

test('on view emits independent dynamic label coordinates and an explicit no-space diagnostic',()=>{
  const source=`
use labels from "std/labels"
input first:f32=42.0
input extent:f32=100.0
on view(_alpha){
  let r=labels.row(vec4(first,48.0,0.0,0.0),vec4(20.0),2,0.0,extent,4.0)
  if r.status==labels.SOLVED{
    text(vec2(8.0,r.centers.x),12.0,vec4(1.0),LEFT,"A")
    text(vec2(8.0,r.centers.y),12.0,vec4(1.0),LEFT,"B")
  }
  if r.status==labels.NO_SPACE{
    text(vec2(0.0),12.0,vec4(1.0),LEFT,"missing {r.missing:.1}")
  }
}`;
  const code=compile(mem,{...src(source),portable:true,verify:validate});
  assert.deepEqual(code.diags.list,[]);
  assert.ok(code.proof.ok);
  const p=instantiate(code);p.init();
  const {api}=ports(p);
  const view=(first,extent=100)=>{
    api.write({first,extent});
    p.view(0,1280,720);
    return p.drain().hud.map(h=>[h.text,h.at[1]]);
  };
  assert.deepEqual(view(42),[['A',33],['B',57]]);
  assert.deepEqual(view(48),[['A',36],['B',60]]);
  assert.deepEqual(view(52),[['A',62],['B',38]]);
  assert.deepEqual(view(52,40),[['missing 4.0',0]]);
  assert.deepEqual(view(42),[['A',33],['B',57]]);
});
