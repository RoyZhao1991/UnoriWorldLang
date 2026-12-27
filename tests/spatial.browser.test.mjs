import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

// Real WL model, ports, WGSL kernels and renderer. Only the input phase changes
// between frames. No per-frame point transfers or JS geometry evaluation.
const scene=`
use rig from "std/rigcam"
use change from "std/change"
use stock from "std/stock"
input phase:f32=0.0
storage startShape:[vec4;4096]
storage endShape:[vec4;4096]
storage pointShape:[vec4;4096]
storage schedule:[vec4;4096]
storage phaseNow:[f32;1]
compute transition(i) frame -> pointShape {
  let f=schedule[i]
  let t=change.local(phaseNow[0],f.x,f.y)
  return mix(startShape[i],endShape[i],t)
}
cloud {count:4096,positions:"pointShape",life:0,radius:1.5,color:[0.1,0.5,1.0,0.5]}
material Face blend {
  surface(q){return Surface{albedo:vec3(0.0),normal:q.normal,unlit:true,glow:vec3(1.0,0.3,0.1),opacity:q.tint.w}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  let pose=rig.frame(vec3(0.0),NO_ROTATION,50deg,1.0,vec2(0.5),1.0,0.65)
  camera{eye:pose.eye,look:pose.look,up:pose.up,fov:pose.fov,near:pose.near,range:pose.range}
  let opacity=change.layers(change.ease(phase),0.0).model
  if opacity>0.0{draw stock.Panel with Face at translate(vec3(0.0)) tint vec4(1.0,1.0,1.0,opacity)}
}`;

test('04.02–04.06 upload once, GPU morph a filled panel into a triangular contour and back through unequal samples',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-spatial-'));
  const b=await launch({width:320,height:320,developer:false});
  try{
    const file=join(dir,'morph.html');
    writeFileSync(file,webPage(compile(mem,{...src(scene),portable:true})));
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x320');
    await p.ready(30000);
    const n=await p.ev(`(()=>{
      const {spatial,compute}=wl.world;
      const a=spatial.sample({positions:[-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],indices:[0,1,2,0,2,3]},4096);
      const b=spatial.sample({positions:[-.5,-.5,0,.5,-.5,0,0,.5,0],indices:[0,1,2]},256,'outline');
      const motion=spatial.morph(a,b);
      window.compareAt=async t=>{
        wl.io.write({phase:t});compute.write('phaseNow',[t]);await wl.pixels(0);
        const actual=await compute.read('pointShape');
        const expected=motion.evaluate(t);
        let error=0;
        for(let i=0;i<4096;i++){
          for(let k=0;k<3;k++)error=Math.max(error,Math.abs(actual[i*4+k]-expected.positions[3*i+k]));
          error=Math.max(error,Math.abs(actual[4*i+3]-expected.weights[i]));
        }
        return error;
      };
      return motion.upload(compute,{from:'startShape',to:'endShape',timing:'schedule'});
    })()`);
    assert.equal(n,4096);
    await p.settle();
    const images=[];
    for(const t of [0,.5,1,0]){
      const err=await p.ev('compareAt('+t+')');
      assert.ok(err<.00001,'GPU / CPU delta '+err);
      images.push(await p.pixels(0));
    }
    assert.ok(diff(images[0],images[1]).meanAbs>1);
    assert.ok(diff(images[1],images[2]).meanAbs>1);
    assert.ok(diff(images[0],images[3]).meanAbs<.01);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
    assert.deepEqual(p.errors(),[]);
  }finally{await b.close();rmSync(dir,{recursive:true,force:true})}
});
