import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from './util.mjs';

const tile=`mesh Tile {
 let a=vert(vec3(0.0))
 let b=vert(vec3(1.0,0.0,0.0))
 let c=vert(vec3(0.0,1.0,0.0))
 tri(a,b,c)
}`;
const program=(body,helper='')=>`${tile}
${helper}
material M { surface(f){ ${body} } }
world { place Tile with M at transform(vec3(0.0),NO_ROTATION,vec3(1.0)) }`;
const surface='Surface{albedo:vec3(0.5),normal:f.normal,metal:0.8}';
const spectral=/\b(?:materialSpectra|measured)\b/;
for(const release of [false,true]){
  test('raster linker eliminates only unreachable measured responses, release='+release,()=>{
    for(const x of [surface,surface.replace('0.8','0.8,spectrum:0.0')]){
      const p=program('return '+x);
      const a=build(p,{opt:false,release}),b=build(p,{release});
      assert.match(a.wgsl,spectral);
      assert.doesNotMatch(b.wgsl,spectral);
      assert.ok(b.wgsl.length<a.wgsl.length-3500);
      assert.match(b.wgsl,/fn brdf\(/);
      assert.match(b.wgsl,/fn shade\(/);
      assert.match(b.wgsl,/fn coat\(/);
    }
  });
  test('any possible spectral response retains the only table and both lookups, release='+release,()=>{
    for(const p of [
      ...['1.0','f.world.x','if f.world.x>0.0 {3.0}else{0.0}'].map(v=>program('return '+surface.replace('0.8','0.8,spectrum:'+v))),
      program('var m='+surface+'\n m.spectrum=f.tint.x\n return m'),
      program('return paint('+surface+',f.world.y)','fn paint(m:Surface,k:f32)->Surface {\n var b=m\n b.spectrum=k\n return b\n}')
    ]){
      const c=build(p,{release});
      assert.equal(c.wgsl.split('const materialSpectra=').length,2);
      assert.equal(c.wgsl.match(/\bmeasured\(/g)?.length,4);
    }
  });
}
