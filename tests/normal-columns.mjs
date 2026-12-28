// Compare the GL-free WGSL output of the checked WL differentiation pass
// against an independent fourth-order CPU reference. Inputs are binary32.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {wgslFunctions} from '../src/wgsl-functions.mjs';
import {renderTemplate} from '../src/render-functions.mjs';
import {cases,oracle,gradient,program,convergence} from './normal-reference/oracle.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {read} from './normal-reference/read.mjs';
import {ROOT} from './util.mjs';
import {focus} from './focus.mjs';
import {webPage} from '../src/web.mjs';

const [mode='--audit',path=join(ROOT,'evidence/differentials/columns.json')]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
const slots=wgslFunctions(renderTemplate)('safe_normalize3',['vec3f'],'vec3f');
const names=['nested','flat'];
const input=cases.flatMap(({point,face,tint,dx,dy})=>[...point,0,...face,0,...tint,...dx,0,...dy,0]);
const code=`struct NormalGradient { n:vec3f, dx:vec3f, dy:vec3f }
${slots}
${names.map(id=>{
  const f=gradient(id,id+'Slope');
  assert.ok(f);
  return f;
}).join('\n')}
@group(0) @binding(0) var<storage,read> inputs:array<vec4f>;
@group(0) @binding(1) var<storage,read_write> samples:array<NormalGradient>;
@compute @workgroup_size(1) fn compare(@builtin(global_invocation_id) id:vec3u){
  let k=id.x*5u;
  ${names.map((id,j)=>`samples[id.x*2u+${j}u]=${id}Slope(inputs[k].xyz,inputs[k+1u].xyz,inputs[k+2u],inputs[k+3u].xyz,inputs[k+4u].xyz);`).join('\n  ')}
}`;
const header={samples:digest(JSON.stringify(cases)),shader:digest(code),probe:digest(read.toString()),
  programs:names.map(id=>digest(program(id)))};
if(mode==='--run'){
  const pages={probe:webPage(focus())};
  await openPages(320,pages,open=>open('probe',async p=>{
    const data=await p.ev('('+read+')(...'+JSON.stringify([code,input,cases.length])+')');
    writeFileSync(path,JSON.stringify({header,...data})+'\n',{flag:'wx'});
  }));
}
const data=JSON.parse(readFileSync(path));
assert.deepEqual(data.header,header);
assert.ok(data.browser&&data.adapter.vendor&&!data.adapter.fallback);
assert.equal(data.rows.length,cases.length*24);
const maxima={n:0,dx:0,dy:0};
for(const [i,s] of cases.entries()){
  const reference=oracle(s);
  for(const [j,axis] of Object.keys(maxima).entries()){
    const at=24*i+4*j;
    for(let k=0;k<3;k++){
      const a=data.rows[at+k],b=data.rows[at+12+k];
      assert.equal(a,b);
      assert.ok(Number.isFinite(a));
      maxima[axis]=Math.max(maxima[axis],Math.abs(a-reference[axis][k]));
    }
  }
}
console.log(JSON.stringify({convergence:convergence(),maxima}));
assert.ok(Math.max(...Object.values(maxima))<2e-6);
