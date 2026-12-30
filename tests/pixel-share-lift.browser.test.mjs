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

// Eight stripes expose every nibble of the computed f32, including its
// low mantissa bits that an ordinary linear target could quantize away.
const source=`use stock from "std/stock"
uniform axis:vec2=vec2(0.0)
material Probe {surface(f){
  let p=axis.yx
  let wave=sin(cos(atan2(p.x,p.y)))
  let stripe=clamp(i32(f.uv.x*8.0),0,7)
  let part=f32((bits(wave)>>(stripe*4))&15)/16.0
  let color=vec3(part,0.5+0.4*wave,f.uv.y)
  return Surface{albedo:vec3(0.0),normal:f.normal,glow:color,unlit:true}
}}
world{place stock.Panel with Probe at transform(vec3(0.0),NO_ROTATION,vec3(2.0))}
on view(a){
  axis=vec2(a*4.0-2.0,0.375-a)
  if a==0.5{axis=vec2(-0.0,-1.0)}
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:60deg}
  grade{bloom:0.0,vignette:0.0}
}`;

async function exercise(){
  const rows=[];
  function encode(bytes){
    let s='';
    for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  }
  for(const a of [0,.125,.25,.375,.5,.625,.75,.875,.5,0]){
    const pixels=await wl.pixels(a),hdr=await wl.renderer.readRadiance();
    rows.push({a,format:hdr.format,hdr:encode(hdr.bytes),rgba:encode(pixels),state:wl.hash()});
  }
  if(wl.trap||wl.lost||wl.renderer.errors.length)throw Error('WebGPU failure');
  return rows;
}

test('dynamic vertex scalar lift matches the fragment path including f32 bit stripes and the vertical axis',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-flat-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:160,height:90,developer:false});
  t.after(()=>b.close());
  const runs=[];
  for(const pixelLift of [false,true]){
    const c=compile(mem,{...src(source),portable:true,pixelLift});
    assert.equal(c.wgsl.includes('o.wl_flat=bitcast<u32>'),pixelLift);
    const path=join(dir,'flat-'+pixelLift+'.html');
    writeFileSync(path,webPage(c,undefined,{inspectRadiance:true}));
    const p=await b.page(pathToFileURL(path).href+'?manual=1&size=160x90');
    try{
      await p.ready();
      const rows=await p.ev('('+exercise+')()',60000);
      assert.deepEqual(p.errors(),[]);
      assert.equal(rows.length,10);
      assert.ok(new Set(rows.map(x=>x.hdr)).size>=5);
      for(const key of ['hdr','rgba']){
        assert.ok(rows[4][key]===rows[8][key],key+' vertical');
        assert.ok(rows[0][key]===rows[9][key],key+' revisit');
      }
      runs.push(rows);
    }finally{await p.close();}
  }
  for(const [i,a] of runs[0].entries()){
    const b=runs[1][i];
    assert.equal(a.state,b.state);
    assert.equal(a.format,b.format);
    for(const key of ['hdr','rgba']){
      const x=Buffer.from(a[key],'base64'),y=Buffer.from(b[key],'base64');
      assert.equal(x.length,160*90*(key==='hdr'&&a.format==='rgba16float'?8:4));
      assert.equal(x.length,y.length);
      assert.equal(x.findIndex((v,j)=>v!==y[j]),-1,key+' first differing byte at a='+a.a);
    }
  }
});
