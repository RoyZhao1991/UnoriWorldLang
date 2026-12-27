import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// The reflected plane fully covers the camera at z=8. Every pixel has an
// analytic answer, including both ends of each shared triangle diagonal.
const scene=readFileSync(new URL('../acceptance/07/mirror-seam.wl',import.meta.url),'utf8').trim();

test('07.03 single reflection keeps shared edges closed for materials, explicit radiance and vertex passes',async t=>{
  const pages={};
  for(const [name,text] of [
    ['ordinary',scene],
    ['explicit',scene.replace('vec3(12.0))','vec3(-12.0,12.0,12.0)) radiance vec3(0.25,0.75,0.75)')],
    ['varying',scene.replace('material Card {','material Card {varying(v){return vec4(v.uv,0.25,0.75)}')
       .replace('glow:color','glow:vec3(f.attr.z,f.attr.w,0.75)')]
  ]){
    const c=compile(mem,{...src(text),portable:true});
    const old=webPage(c,undefined,{watertightRays:false}),current=webPage(c);
    assert.notEqual(digest(old),digest(current));
    pages[name+'Old']=old;
    pages[name]=current;
  }
  await openPages(320,pages,async visit=>{
    for(const name in pages)await visit(name,async p=>{
      const f=await linearFrame(p,[0,0,320,180]);
      const holes=f.hdr.filter((v,i)=>i%3===1&&v<.2).length;
      t.diagnostic(JSON.stringify({name,holes,hdr:digest(new Float32Array(f.hdr)),rgba:digest(f.rgba)}));
      // Legacy holes vary with GPU contraction and rounding.
      if(!name.endsWith('Old')){
        assert.equal(holes,0);
        checkLinear(t,f,()=>[.25,.75,.75],{name},320*180*3);
      }
    });
  });
});
