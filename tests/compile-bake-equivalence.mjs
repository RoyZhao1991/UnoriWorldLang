// node tests/compile-bake-equivalence.mjs /path/to/unpacked/previous/tree
// Both compilers read the same WL entry. Hash the complete portable products,
// including Wasm custom sections and the runtime embedded in the HTML.
import assert from 'node:assert/strict';
import {archivedDriver} from './bake-driver.mjs';
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

assert.ok(process.argv[2],'expected the root directory of the previous WorldLang source archive');
const root=fileURLToPath(new URL('../',import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function toolchain(dir){
  const load=file=>import(pathToFileURL(join(dir,'src',file)));
  const {compile}=await load('compile.mjs'),{webPage}=await load('web.mjs');
  return {compile,webPage,compilerSHA256:sha(readFileSync(join(dir,'src/compile.mjs')))};
}
const check=process.argv[2]==='--check';
const json=p=>JSON.parse(readFileSync(join(root,p),'utf8'));
const record=check&&json('evidence/branch/equivalence.json');
const current=await toolchain(root),previous=check?null:await toolchain(realpathSync(process.argv[2]));
const layoutSHA256=sha(readFileSync(join(root,'src/bake-layout.mjs')));
const camera='camera{eye:vec3(0.0,1.0,5.0),look:vec3(0.0)}';
const view='\non view(_a){'+camera+'}\n';

// An off-centre mesh makes the signed transform of the centre observable
// independently of absolute scale in the box and sphere extents.
const rotated=`use form from "std/form"
mesh Box {form.box(vec3(0.73,-0.2,0.41),vec3(1.1,0.4,1.8),NO_ROTATION);displaced(0.1,0.01)}
material Solid {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
material Veil blend {surface(f){return Surface{normal:f.normal,albedo:vec3(0.3),opacity:0.4}}}
material Raised {
  displace(v){return v.normal*0.04}
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.2)}}
}
world{
  for i in 0..65{
    let q=axis_angle(normalize(vec3(1.0,-2.0,3.0)),0.17*f32(i/2))
    let p=vec3(f32(i%9),f32(i/9),-0.37*f32(i))
    let pose=transform(p,q,vec3(-1.3,0.3+0.01*f32(i/2),2.1))
    if i%3==0{place Box with Veil at pose}
    else{place Box with Solid at pose tint vec4(0.8,0.4,0.2,1.0)}
  }
  place Box with Raised at translate(vec3(0.0))
}
on view(_a){
  ${camera}
  draw Box with Solid at translate(vec3(0.5))
}`;
const packed=`use form from "std/form"
mesh Cell {form.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Dye display {surface(f){return Surface{normal:f.normal,albedo:#328baa}}}
world{for i in 0..33{place Cell with Dye at translate(vec3(f32(i),0.0,0.0))}}
`+view;

// 43 x 43 quads exceed the compiler's region threshold. Both authored
// batches must acquire regional siblings, including their ray attributes.
const clustered=`use waves from "std/waves"
use field from "std/light"
cinema {reflection:1.0,rayMaterials:true,rayTriangles:8192}
mesh Grid {waves.tile(43,0.08)}
material Stone {surface(f){return Surface{normal:f.normal,albedo:vec3(0.2)}}}
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.6)}}}
world{
  field.volume(vec3(-2.0),vec3(2.0),0.5)
  field.source(vec3(0.0),vec3(0.25),vec3(1.0,0.35,0.15))
  place Grid with Stone at transform(vec3(0.0),yaw(32deg),vec3(4.0,1.0,3.0))
  place Grid with Tile at translate(vec3(1.25)) radiance vec3(0.3,0.6,0.1)
}`+view;
const water=`use waves from "std/waves"
mesh Field {waves.tile(9,0.09)}
material Flow medium deep {
  displace(v){return vec3(0.0,0.05*sin(v.time),0.0)}
  surface(f){return Medium{normal:f.normal,ior:1.33,absorption:vec3(0.2)}}
}
world{
  place Field with Flow at transform(vec3(1.0,-2.0,0.0),yaw(37deg),vec3(-2.5,0.5,1.25))
  place Field with Flow at translate(vec3(-0.5,0.25,0.0))
}`+view;
const cases=[
  ['empty-world','world{}'+view, m=>m.nStatic===0&&m.sourceInstances===0],
  ['rotated-mixed',rotated,m=>m.nStatic===66&&m.batches.length===3&&m.nodes>1&&!m.motion.fixedCasters],
  ['packed-display',packed,m=>m.nStatic===33&&m.layout.staticFields?.length>0],
  ['unpacked-display',packed,m=>m.nStatic===33&&!m.layout.staticFields,{packStatic:false}],
  ['clustered-light',clustered,m=>m.clusters.length>0&&m.nStatic===2*m.clusters[0].regions.length&&
    m.lightGrid?.length===3&&m.layout.ray_colors&&m.rayShader],
  ['displaced-medium',water,m=>m.motion.region?.length===6&&m.materials.some(x=>x.medium==='deep')],
  ['examples/solstice/main.wl',null,m=>m.rayMedia&&m.layout.ray_colors&&m.nStatic>0]
];
const smoke=json('evidence/portable70.json').results;
assert.equal(smoke.length,70);
for(const {id} of json('acceptance/review.json')){
  cases.push(['acceptance/'+id.slice(0,2)+'/'+id+'.wl',null,()=>true,{release:true}]);
}
assert.equal(cases.length,77);
function build(tool,entry,text,options,covered){
  const readFile=p=>resolve(p)===entry?text:readFileSync(p,'utf8');
  const c=tool.compile(entry,{...options,readFile});
  assert.ok(covered(c.meta),'missing bake coverage for '+entry);
  const html=tool.webPage(c);
  // Only the historical replay needs the earlier single-bounce layout.
  // Check both complete pages, never substitute a stored hash for output.
  let replay=html;
  if(check&&entry===resolve(root,'tests/generated/clustered-light.wl')){
    const edge=json('evidence/beam/bake-seam.json');
    assert.equal(sha(html),edge.htmlSHA256);
    assert.equal(Buffer.byteLength(html),edge.htmlBytes);
    assert.equal(sha(c.wasm),edge.wasmSHA256);
    replay=tool.webPage(c,undefined,{watertightRays:false});
    assert.notEqual(replay,html);
  }
  return {instances:c.meta.nStatic,batches:c.meta.batches.length,clusters:c.meta.clusters.length,
    wasmBytes:c.wasm.byteLength,wasmSHA256:sha(c.wasm),htmlBytes:Buffer.byteLength(replay),htmlSHA256:sha(replay)};
}
const results=[];
for(const [id,source,covered,extra] of cases){
  const path=source===null?id:'tests/generated/'+id+'.wl';
  const entry=resolve(root,path),text=source??readFileSync(entry,'utf8');
  const options={portable:true,...extra};
  const before=check?record.results[results.length].before:build(previous,entry,text,options,covered);
  const after=build(current,entry,text,options,covered);
  if(options.release)assert.equal(after.htmlBytes,smoke[results.length-7].bytes,path);
  const equal=before.wasmSHA256===after.wasmSHA256&&before.htmlSHA256===after.htmlSHA256;
  results.push({path,generated:source!==null,sourceSHA256:sha(text),options,before,after,equal});
}
const differences=results.filter(r=>!r.equal).map(r=>r.path);
const data={node:process.version,compilerSHA256:{before:check?record.compilerSHA256.before:previous.compilerSHA256,after:current.compilerSHA256},
  layoutSHA256,results,differences};
if(check)assert.deepEqual({...data,node:record.node,compilerSHA256:{
  ...data.compilerSHA256,after:archivedDriver(current.compilerSHA256)
}},record);
console.log(JSON.stringify(data,null,2));
assert.equal(differences.length,0,'bake output differs for '+differences.join(', '));
