import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,stats} from './browser.mjs';
import {ROOT,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

// Two transparent panels in front of the mirror, a moving mirror and a
// light behind the eye. The main HDR tile is then used in both motion
// and OIT passes. Each pass retains its own single-sample outputs.
const motion=`use s from "std/stock"
universe {adaptive:false}
cinema {reflection:0.7,rayMaterials:true,rayRoughSamples:4,reflectionLayers:2,
  rayTriangles:16,oit:true,taa:0.6,shutter:0.9,curve:"linear"}
input sheets:bool=true
state phase:f32=0.0
on tick(dt){phase+=dt*4.0}
material Silver {
  surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.22,albedo:vec3(1.0)}}
}
material Film blend {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:f.tint.xyz,opacity:0.54,unlit:true}}
}
world{
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,4.0),yaw(180deg),vec3(3.2,2.0,1.0)) radiance vec3(0.08,0.4,0.9)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let shift=sin(phase)
  draw s.Panel with Silver at transform(vec3(0.5*shift,0.0,0.0),yaw(0.1*shift),vec3(2.8,1.65,1.0))
  if sheets{
    draw s.Panel with Film at transform(vec3(-0.22,0.22*shift,0.6),NO_ROTATION,vec3(1.1,0.7,1.0)) tint vec4(1.0,0.12,0.03,1.0)
    draw s.Panel with Film at transform(vec3(0.18,0.0,0.95),NO_ROTATION,vec3(0.71,0.51,1.0)) tint vec4(0.1,1.0,0.12,1.0)
  }
}`;

const hash=data=>createHash('sha256').update(data).digest('hex');
const on='meta.cinema?.rayRoughSamples?colors',off='false?colors';
function pair(compiled){
  const html=webPage(compiled);
  assert.equal(html.split(on).length,2);
  assert.ok(!html.includes(off));
  const separate=html.replace(on,off);
  assert.ok(separate.replace(off,on)===html);
  return [separate,html];
}

async function record(page,oit){
  await page.ready(45000);
  await page.settle();
  const frames=[];
  async function capture(width,height){
    const rgba=await page.pixels();
    assert.equal(rgba.length,width*height*4);
    assert.ok(stats(rgba).std>5);
    const r=await page.ev(`(()=>{
      const m=wl.world.metrics(),c=wl.world.cinema.stats;
      return {gpu:m.gpuKnownBytes,targets:m.bytes.targets,cinema:c.targetBytes,reuse:c.reusedTargetBytes,
        passes:c.passes,oit:c.oit,adapter:m.adapter,scale:wl.renderScale,errors:wl.renderer.errors,
        lost:wl.lost,trap:wl.trap,transient:GPUTextureUsage.TRANSIENT_ATTACHMENT??0};
    })()`);
    assert.equal(r.oit,oit);
    assert.equal(r.passes,oit?6:5);
    assert.equal(r.adapter.fallback,false);
    assert.doesNotMatch(JSON.stringify(r.adapter),/swiftshader|llvmpipe/i);
    assert.deepEqual([r.scale,r.lost,r.trap,r.errors],[1,0,null,[]]);
    frames.push({width,height,rgba,...r});
  }
  for(const [width,height] of [[320,180],[256,144],[320,180]]){
    await page.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    assert.ok(await page.until('document.querySelector("canvas").width==='+width+
      '&&document.querySelector("canvas").height==='+height));
    await capture(width,height);
    await page.ev('wl.step(9)');
    await capture(width,height);
    assert.ok(!frames.at(-1).rgba.equals(frames.at(-2).rgba),'expected motion');
  }
  if(oit){
    // Freeze the scene and remove one contribution at a time. This
    // catches a pass that is encoded but never contributes to the output.
    await page.ev('wl.world.cinema.set({taa:0,shutter:0});true');
    await capture(320,180);
    await page.ev('wl.io.write({sheets:false});true');
    await capture(320,180);
    assert.ok(!frames.at(-1).rgba.equals(frames.at(-2).rgba),'missing OIT');
    await page.ev('wl.world.cinema.set({reflection:0});wl.io.write({sheets:true});true');
    await capture(320,180);
    assert.ok(!frames.at(-1).rgba.equals(frames.at(-3).rgba),'missing reflection');
  }
  assert.deepEqual(page.errors(),[]);
  return frames;
}
test('07.03 reusing MSAA colour attachments preserves every RGBA byte across resize, motion and OIT',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-reuse-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:180,developer:false});
  t.after(()=>b.close());
  for(const [label,oit,c] of [
    ['veil',false,compile(join(ROOT,'examples/veil/main.wl'),{portable:true})],
    ['motion',true,compile(mem,{...src(motion),portable:true})]
  ]){
    const runs=[];
    for(const html of pair(c)){
      const file=join(dir,label+runs.length+'.html');
      writeFileSync(file,html);
      const p=await b.page(pathToFileURL(file).href+'?manual=1&quality=native');
      try{runs.push(await record(p,oit));}finally{await p.close();}
    }
    const [baseline,reused]=runs;
    assert.equal(baseline.length,reused.length);
    const summary=reused.map((a,i)=>{
      const b=baseline[i],expected=a.width*a.height*32*(oit?2:1);
      assert.deepEqual([a.width,a.height,a.adapter,a.transient],[b.width,b.height,b.adapter,b.transient]);
      assert.ok(a.rgba.equals(b.rgba),label+' frame '+i);
      assert.equal(b.reuse,0);
      assert.equal(a.reuse,expected);
      for(const field of ['gpu','targets','cinema'])assert.equal(b[field]-a[field],expected,label+' '+field);
      return {width:a.width,height:a.height,bytes:[b.gpu,a.gpu],saved:a.reuse,rgba:hash(a.rgba)};
    });
    t.diagnostic(JSON.stringify({label,adapter:reused[0].adapter,transient:reused[0].transient,frames:summary}));
  }
});
