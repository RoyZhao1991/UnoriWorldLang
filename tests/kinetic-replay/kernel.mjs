// CPU-only boundary checks for the output-only rendering path. Does not
// start the browser, and does not substitute for GPU transition coverage.
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]??'candidate');
const load=path=>import(pathToFileURL(join(root,path)).href);
const {depthProfile}=await load('runtime/cinema.js');
const {compile}=await load('src/compile.mjs');
const {webPage}=await load('src/web.mjs');
const {instantiate}=await load('wl.mjs');
const {keys,controls}=await load('tests/kinetic-peer/build.mjs');
const c=compile(join(root,'examples/kinetic/main.wl'),{portable:true}),m=c.meta;
assert.deepEqual(c.diags.json(),[]);
assert.ok(depthProfile(m));
assert.deepEqual(m.cinema,{curve:'reinhard'});
assert.equal(m.nStatic,100);
assert.equal(m.batches.length,2);
assert.deepEqual(m.meshes.map(x=>x.lods[0][1]),[6144,6144]);
const cases=[
 {cinema:undefined},{emptyDepth:true},{rayShader:true},{cinemaLights:{capacity:10}},
 {layout:{...m.layout,ray_colors:{}}},{materials:[]},
 ...['reflect','display','blend','medium'].map(k=>({materials:m.materials.map(x=>({...x,[k]:true}))})),
 ...['taa','shutter','gi','contact','scatter','aperture','reflection','contrast','exposure','saturation','oit','flare']
   .map(key=>({cinema:{...m.cinema,[key]:1}}))
];
for(const x of cases)assert.equal(depthProfile({...m,...x}),false,JSON.stringify(x));
for(const curve of ['linear','reinhard','aces'])assert.ok(depthProfile({...m,cinema:{curve,gamut:'p3',headroom:2}}));
const page=webPage(c);
for(const text of ['screen.choose?.()','screen.single','colorOnly()','screen.images','frame.image'])assert.ok(page.includes(text),text);
for(const w of [1920,3840]){
 const p=instantiate(c),tick=controls();p.init();
 for(let i=0;i<112;i++){
  const k=keys[i%keys.length],state=tick(k);
  if(k){p.key(k,1);p.key(k,0);}
  p.tick();p.view(0,w,w*9/16);
  const {frame,uniforms,n_dyn}=p.meta.layout;
  assert.equal(p.i32[n_dyn.addr/4],0);
  assert.deepEqual(Array.from(p.f32.slice(uniforms.addr/4,uniforms.addr/4+4)),state.slice(0,4));
  assert.deepEqual(Array.from(p.f32.slice(frame.addr/4+48,frame.addr/4+52)),[1,0,0,1]);
 }
}
// Every finite packed channel maps exactly onto a non-negative binary16
// value before saturation. Include the full upper tail above 62000.
function packed(code,m){
 const unit=1<<m,e=code>>m;
 return ((e?1:0)+(code&(unit-1))/unit)*2**(Math.max(e,1)-15);
}
function toHalfFloor(x){
 const step=2**(Math.max(-14,Math.floor(Math.log2(x)))-10);
 return Math.floor(x/step)*step;
}
let checked=0;
for(const mantissa of [5,6])for(let code=0;code<31*(1<<mantissa);code++){
 const v=packed(code,mantissa);
 assert.equal(toHalfFloor(v),v);
 const apply=x=>toHalfFloor(Math.min(62000,Math.max(0,x)));
 const source=apply(v),transport=apply(source),history=toHalfFloor(transport),lens=apply(history);
 assert.equal(lens,apply(v));
 checked++;
}
console.log('Validated geometry, grade, 112 states at both widths,',cases.length,'exclusions and',checked,'finite channel values');
for(const variant of ['native','mean','rne','rne4k']){
 const q=JSON.parse(readFileSync(new URL('evidence/resolve/oracle-'+variant+'.json',import.meta.url)));
 const first=q.frames[0],pixels=q.w*q.w*9/16;
 assert.equal(first.maps.at(-1).total,0);
 for(const view of first.means)for(const entry of view){
   assert.equal(entry.exact+entry.low+entry.high,pixels);
   if(variant.startsWith('rne'))assert.equal(entry.exact,pixels);
 }
 if(variant==='native')assert.equal(first.maps[0].total,8);
 console.log(variant,'raw MSAA sample differences',first.maps.at(-1).total,'resolved differences',first.maps[0].total,'CPU mismatches by side',first.means.map(x=>x.reduce((s,c)=>s+c.low+c.high,0)));
}
