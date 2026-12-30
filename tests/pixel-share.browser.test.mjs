import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';

const source=`use stock from "std/stock"
storage sensor:[vec2;299]
storage field:[vec4;299]
compute basis(i) frame -> field {
  let p=sensor[i]
  let a=atan2(p.y,p.x)
  return vec4(p,a,sin(a))
}
material Probe {surface(f){
  let i=i32(f.uv.x*299.0)
  let q=field[i].yx
  let x=sin(atan2(q.x,q.y))
  let y=sin(atan2(field[i].y,field[i].x))
  let gain=0.2+0.1*cos(sin(f.local.x))
  let other=0.2+0.1*cos(sin(f.local.x))
  let color=vec3(0.5+x*gain,0.5+y*other,0.5+field[i].w*gain)
  return Surface{albedo:vec3(0.0),normal:f.normal,glow:color,unlit:true}
}}
world{place stock.Panel with Probe at transform(vec3(0.0),NO_ROTATION,vec3(5.0))}
on view(a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}
  grade{bloom:0.0,vignette:0.0}
}`;

async function exercise(){
  const g=wl.world.compute,trace=[];
  function encode(a){
    const bytes=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
    let s='';
    for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  }
  async function take(label){
    const rgba=await wl.pixels(0),{bytes,format}=await wl.renderer.readRadiance();
    const sensor=await g.read('sensor'),field=await g.read('field');
    const center=4*(45*160+80);
    trace.push({label,format,rgba:encode(rgba),hdr:encode(bytes),sensor:encode(sensor),field:encode(field),
      center:Array.from(rgba.slice(center,center+3))});
  }
  const batch=k=>Float32Array.from({length:598},(_,i)=>((i*23+k*151)%257-128.5)/64);
  g.write('sensor',batch(0));await take('initial');
  g.write('sensor',new Float32Array([1,0,1,-0,-0,1,-0,-1]),148);await take('partial');
  for(let i=1;i<=2;i++){g.write('sensor',batch(i));await take('refresh '+i);}
  // The public buffer no longer obeys the producer's equation. A paused
  // renderer must use the actual x,y to compute red/green and w for blue.
  wl.world.pause();
  const inconsistent=sign=>Float32Array.from({length:1196},(_,i)=>[0,sign,0,-sign][i%4]);
  g.write('field',inconsistent(1));await take('write');
  const saved=await g.snapshot();
  wl.renderer.device.queue.writeBuffer(g.buffer('field'),0,inconsistent(-1));
  wl.renderer.redraw();await take('escaped');
  g.restore(saved);await take('restore');
  wl.world.resume();await take('resume');
  if(wl.trap||wl.lost||wl.renderer.errors.length)throw Error('WebGPU failure');
  return trace;
}

test('single-pixel call reuse preserves linear radiance, display and mutable GPU state',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-pixel-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:160,height:90,developer:false});
  t.after(()=>b.close());
  const runs=[];
  for(const pixelShare of [false,true]){
    const c=compile(mem,{...src(source),portable:true,pixelShare});
    assert.equal(c.wgsl.includes('let wl_pixel_'),pixelShare);
    const path=join(dir,'pixel-'+pixelShare+'.html');
    writeFileSync(path,webPage(c,undefined,{inspectRadiance:true}));
    const p=await b.page(pathToFileURL(path).href+'?manual=1&size=160x90');
    try{
      await p.ready();
      const trace=await p.ev('('+exercise+')()',60000);
      assert.deepEqual(p.errors(),[]);
      assert.equal(trace.length,8);
      for(const row of trace){
        assert.equal(Buffer.from(row.rgba,'base64').length,160*90*4);
        assert.equal(Buffer.from(row.hdr,'base64').length,160*90*(row.format==='rgba16float'?8:4));
      }
      assert.ok(trace[4].center[0]>trace[4].center[2]+10);
      assert.ok(trace[5].center[0]<trace[5].center[2]-10);
      for(const key of ['hdr','rgba','sensor','field']){
        assert.ok(trace[4][key]===trace[6][key],'restore '+key);
        assert.ok(trace[3][key]===trace[7][key],'resume '+key);
      }
      assert.ok(trace[0].hdr!==trace[1].hdr);
      runs.push(trace);
    }finally{await p.close();}
  }
  for(const [i,reference] of runs[0].entries()){
    const actual=runs[1][i];
    assert.equal(actual.format,reference.format);
    for(const key of ['hdr','rgba','sensor','field']){
      const a=Buffer.from(reference[key],'base64'),b=Buffer.from(actual[key],'base64');
      assert.equal(b.length,a.length);
      assert.equal(a.findIndex((byte,j)=>byte!==b[j]),-1,reference.label+' '+key+' first differing byte');
    }
  }
});
