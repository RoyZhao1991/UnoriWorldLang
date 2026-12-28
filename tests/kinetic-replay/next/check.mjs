// CPU-only preflight of the isolated third experiment. Never modifies the
// measured builds. The argument must be a separately patched local fixture.
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]);
const get=p=>import(pathToFileURL(join(root,p)).href);
const {compile}=await get('src/compile.mjs');
const {webPage}=await get('src/web.mjs');
const {instantiate}=await get('wl.mjs');
const {keys}=await get('tests/kinetic-peer/build.mjs');
const c=compile(join(root,'examples/kinetic/main.wl'),{portable:true});
assert.deepEqual(c.diags.json(),[]);
const source=webPage(c);
const post=readFileSync(join(root,'runtime/post.wgsl'),'utf8');
assert.ok(post.includes('textureSampleLevel(radiance,trilinear'));
assert.ok(post.includes('textureSampleLevel(bloomTex, smp, i.uv, 0.0).rgb / 5.0, F[12].y)'));
const loop=source.match(/const postEnd=[^\n]+?;\s*for\(let i=updateDepth[^\n]+?run\(T.post\[i\],i<2\?rect:null\);/);
assert.ok(loop,'patch missing or runtime graph changed');
const run=Function('rays','f32','at','updateDepth','emptyDepth','T','rect','run',loop[0]);
const f32=new Float32Array(50);
let cases=0;
for(const mips of [1,2,3,4,5,6])for(const rays of [false,true])for(const emptyDepth of [false,true])
for(const updateDepth of [false,true])for(const gain of [0,-0,1e-30,.25,1]){
 const post=Array.from({length:2+mips+(mips>1?1:0)},(_,i)=>i);
 f32[49]=gain;
 const calls=[];
 run(rays,f32,key=>{assert.equal(key,'frame');return 0;},updateDepth,emptyDepth,{post},'bounds',(i,rect)=>calls.push([i,rect]));
 const ao=updateDepth&&!emptyDepth?[[0,'bounds'],[1,'bounds']]:[];
 const chain=gain!==0||rays?post.slice(2).map(i=>[i,null]):[];
 assert.deepEqual(calls,[...ao,...chain]);
 cases++;
}
for(const w of [1920,3840]){
 const p=instantiate(c);
 p.init();
 for(let i=0;i<112;i++){
  const key=keys[i%keys.length];
  if(key){p.key(key,1);p.key(key,0);}
  p.tick();
  p.view(0,w,w*9/16);
  assert.equal(p.f32[c.meta.layout.frame.addr/4+49],0);
 }
}
console.log('Pass schedules verified',cases,'and 112 gain values per size. No GPU or equivalence claim.');
