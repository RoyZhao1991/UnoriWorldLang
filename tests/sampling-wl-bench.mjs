// Same OBJ triangles, sample counts, order, ID multiplicities and output bytes.
// Measures CPU table availability at startup, including optional decompression.
// Rendering, network transfer, Base64, GPU allocation and upload are excluded.
import assert from 'node:assert/strict';
import {cpus} from 'node:os';
import {gzipSync,gunzipSync} from 'node:zlib';
import {parseObj} from '../src/mesh.mjs';
import {createSpatial} from '../runtime/spatial.js';
import {instantiate} from '../wl.mjs';
import {build} from './util.mjs';

const count=Number(process.env.COUNT??65536);
const rounds=Number(process.env.SAMPLES??24);
assert.ok(Number.isSafeInteger(count)&&count>0&&count<=4194240);
assert.ok(Number.isSafeInteger(rounds)&&rounds>0);
const other=Math.max(1,Math.round(count*.61));
const cube=`v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
f 1 4 3 2
f 5 6 7 8
f 1 2 6 5
f 2 3 7 6
f 3 4 8 7
f 4 1 5 8
`;
const tetra=`v 1 1 1
v -1 -1 1
v -1 1 -1
v 1 -1 -1
f 1 3 2
f 1 2 4
f 1 4 3
f 2 3 4
`;
const base='mesh Cube from "cube.obj"\nmesh Tetra from "tetra.obj"\n';
const baked=base+`
const A:[vec4;${count}]=sample_mesh(Cube,"surface")
const B:[vec4;${other}]=sample_mesh(Tetra,"surface")
const P:[vec4;${count}]=match_samples(A,B)
`;
const {sample,match}=createSpatial();
const a=parseObj(cube),b=parseObj(tetra);
function runtimeTables(){
  const xyz=sample(a,count),xyz2=sample(b,other);
  const {source,target,multiplicityA,multiplicityB}=match(xyz,xyz2);
  const records=p=>{
    const v=new Float32Array(4*(p.length/3));
    for(let i=0,j=0;i<p.length;i+=3,j+=4){
      v[j]=p[i];v[j+1]=p[i+1];v[j+2]=p[i+2];v[j+3]=1;
    }
    return v;
  };
  const link=new Float32Array(4*count);
  for(let i=0;i<count;i++){
    const x=source[i],y=target[i];
    link[4*i]=x;link[4*i+1]=y;link[4*i+2]=multiplicityA[x];link[4*i+3]=multiplicityB[y];
  }
  return [records(xyz),records(xyz2),link];
}

function stats(samples){
  const times=samples.slice().sort((a,b)=>a-b);
  const q=v=>+times[Math.ceil(v*times.length)-1].toFixed(5);
  return {n:times.length,median:q(.5),p95:q(.95),p99:q(.99)};
}

function program(code){
  const start=performance.now();
  const c=build(code,{portable:true},{'cube.obj':cube,'tetra.obj':tetra});
  const compileMs=+(performance.now()-start).toFixed(3);
  const compressed=gzipSync(c.wasm,{level:9});
  const symbols=c.prog.consts.filter(s=>s.meshSample);
  function startProgram(zipped){
    const p=instantiate(zipped?{...c,wasm:gunzipSync(compressed)}:c);
    p.init();
    if(!symbols.length)return runtimeTables();
    return symbols.map(s=>p.f32.subarray(s.addr/4,s.addr/4+s.ty.n*4));
  }
  return {startProgram,build:{compileMs,wasmBytes:c.wasm.byteLength,gzipBytes:compressed.length}};
}

const runtime=program(base),compileTime=program(baked);
const reference=runtime.startProgram(false);
for(const zipped of [false,true]){
  const actual=compileTime.startProgram(zipped);
  assert.equal(actual.length,reference.length);
  for(let k=0;k<actual.length;k++){
    const bytes=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
    assert.ok(bytes(reference[k]).equals(bytes(actual[k])),'table '+k+' was not bit exact');
  }
}
function bench(zipped){
  const a=[],b=[];
  function once(impl,samples){
    const start=performance.now();
    const result=impl.startProgram(zipped);
    const elapsed=performance.now()-start;
    if(samples)samples.push(elapsed);
    assert.equal(result[2].at(-1),reference[2].at(-1));
  }
  for(let i=-3;i<rounds;i++){
    if(i%2){once(runtime,i>=0&&a);once(compileTime,i>=0&&b)}
    else {once(compileTime,i>=0&&b);once(runtime,i>=0&&a)}
  }
  const referenceMs=stats(a),bakedMs=stats(b);
  return {referenceMs,bakedMs,medianRatio:+(referenceMs.median/bakedMs.median).toFixed(3)};
}
console.log(JSON.stringify({
  scope:'CPU startup to bit-identical vec4 tables. Excludes network, Base64, GPU and rendering.',
  reference:'minimal Wasm startup plus runtime sample, match and vec4 packing from pre-parsed OBJ',
  baked:'Wasm startup with sample_mesh and match_samples data segments',
  node:process.version,cpu:cpus()[0].model,counts:[count,other],rounds,verifiedBytes:16*(count*2+other),
  build:{reference:runtime.build,baked:compileTime.build},rawWasm:bench(false),gunzipAndWasm:bench(true),
},null,2));
