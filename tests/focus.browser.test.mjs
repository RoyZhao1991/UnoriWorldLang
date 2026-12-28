import assert from 'node:assert/strict';
import test from 'node:test';
import {webPage} from '../src/web.mjs';
import {openPages} from './scatter-beam.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';
import {press} from './resident-rays.mjs';
import {frame,diff,stats} from './grazing-replay.mjs';
import {focus,source} from './focus.mjs';
import {reference,path,atZ,forward} from './focus-reference.mjs';

async function shot(p){
  const {hdr,rgba,ticks,state,faces}=await p.ev('('+frame+')(0,320)');
  return {hdr,rgba,ticks,state,faces};
}
function page(text,options){
  const c=focus(text,options);
  assert.equal(c.proof.ok,true);
  return webPage(c);
}
const straight=source.replace('caustics:f.tint.z','caustics:0.0');
const crop=[145,80,175,100];
test('07.03 closed glass projects directional flux, not a gain on the finished pixel',async t=>{
  await openPages(320,{live:page(),old:page(straight)},open=>open('live',async p=>{
    const start=await shot(p);
    async function measure(key,opt={},stop=0){
      if(key)await press(p,key);
      const region=stop?[150,84,170,96]:crop;
      const image=await linearFrame(p,region);
      let shadow=0;
      checkLinear(t,image,(x,y)=>{
        const ray=path(x,y,opt);
        for(const [a,b] of [ray.entry,ray.exit])assert.ok(Math.abs(a-3.6)<1.9&&Math.abs(b)<2);
        if(stop&&Math.abs(atZ(ray,5.5)[0]-stop)<.22){shadow++;return [0,0,0];}
        return reference(x,y,opt);
      },{key,opt,stop},image.hdr.length);
      if(stop===4.248)assert.ok(shadow>0&&shadow<image.hdr.length/3);
      if(stop===4.875)assert.equal(shadow,0);
      return image.hdr;
    }
    const strong=await measure(null,{k:.1});
    // The leftmost ray from z=8 lands at -0.809. Rays through the side
    // cannot fill this strip (total internal reflection). Its straight
    // connection still intersects both glass faces at x>1.7.
    const shadow=[124,88,130,92];
    for(let i=0;i<=300;i++){
      const ray=forward(1.7+i*.0097,0,{k:.1});
      assert.ok(ray.receiver[0]>-.81&&ray.jacobian>0);
    }
    const strip=await linearFrame(p,shadow);
    checkLinear(t,strip,()=>[0,0,0],{aperture:'outside'},strip.hdr.length);
    const flat=await measure('Digit1');
    // The reverse ray enters the side at x=1.7. Its z component drops
    // from .8 to .8/1.5 before hitting z=6, below the critical cosine.
    const internal=await linearFrame(p,[82,86,91,94]);
    checkLinear(t,internal,()=>[0,0,0],{totalInternal:true},internal.hdr.length);
    const filled=await linearFrame(p,shadow);
    checkLinear(t,filled,(x,y)=>reference(x,y),{aperture:'flat'},filled.hdr.length);
    await measure('Digit8',{},4.248);
    await measure('Digit9',{},4.875);
    await press(p,'Digit7');
    const weak=await measure('Digit2',{k:-.1});
    assert.ok(strong.every((v,i)=>v>flat[i]&&flat[i]>weak[i]));
    await measure('Digit3',{k:.1});
    await measure('Space',{k:.1,shift:.2});
    await measure('KeyI',{k:.1,shift:.2,ior:1});
    await measure('KeyG',{ior:1,absorption:[0,0,0]});
    await measure('KeyS',{color:0});
    await press(p,'KeyR');
    const reset=await shot(p);
    for(const k of ['hdr','rgba','faces'])assert.equal(reset[k],start[k]);
    await press(p,'Digit4');
    const off=await shot(p),base=(await linearFrame(p,crop)).hdr;
    await open('old',async a=>{
      await press(a,'Digit4');
      const legacy=await shot(a);
      for(const k of ['rgba','faces'])assert.equal(off[k],legacy[k]);
      // Compiling out an entire closure changes Metal contraction choices.
      // Compare every half-float, including pixels outside the analytic crop.
      const deltas=await diff([p,a],'hdr');
      const drift=deltas.length?stats(deltas,'hdr',320):{ulps:0};
      t.diagnostic(JSON.stringify({zeroVsOmitted:drift}));
      assert.ok(drift.ulps<=1&&deltas.length<320);
    });
    await press(p,'Digit5');
    const half=(await linearFrame(p,crop)).hdr;
    const max=Math.max(...half.map((v,i)=>Math.abs(v-.5*(strong[i]+base[i]))));
    assert.ok(max<.0006);
    t.diagnostic(JSON.stringify({start,reset,off,halfMixError:max}));
  }));
});

test('07.03 paired probes and general loop agree under motion, blocked and partial paths',async()=>{
  await openPages(320,{pair:page(),loop:page(source,{general:true})},open=>open('pair',a=>open('loop',async b=>{
    const photos=new Set();
    for(const key of [null,'Space','Digit8','Digit1','Digit9','Digit5','Digit2','KeyG','KeyR']){
      if(key)for(const p of [a,b])await press(p,key);
      const f=await shot(a);
      assert.deepEqual(f,await shot(b));
      photos.add(f.hdr);
    }
    assert.equal(photos.size,8);
  })));
});

test('07.03 sampled rough glass retains straight solar visibility, smooth glass with the same budget focuses',async t=>{
  const smooth=source.replace('curve:', 'rayRoughSamples:2,curve:');
  const rough=smooth.replace('boundary:true,rough:0.0','boundary:true,rough:0.25');
  await openPages(320,{rough:page(rough),smooth:page(smooth)},async open=>{
    await open('rough',async p=>{
      const x=await shot(p);
      await press(p,'Digit4');
      const y=await shot(p);
      for(const k of ['hdr','rgba'])assert.equal(x[k],y[k]);
    });
    await open('smooth',async p=>{
      const image=await linearFrame(p,crop);
      checkLinear(t,image,(x,y)=>reference(x,y,{k:.1}),{roughSamples:2},image.hdr.length);
    });
  });
});

test('07.03 a matched, nested scattering volume preserves projected flux through four crossings',async t=>{
  // Its index and total RGB extinction equal those of the parent. No
  // viewing ray in the analytic crop intersects either volume. In-scattering
  // on the camera side and the particle must not leak into the solar solve.
  const mixed=source.replace('rayTriangles:18,reflectionLayers:2,rayMediumDepth:1',
      'rayTriangles:34,reflectionLayers:4,rayMediumDepth:2,rayOverlap:true,rayScatterSteps:3')
    .replace('sky(_d)',`material Core medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:1.5,rough:0.0,boundary:true,
    absorption:vec3(0.03,0.07,0.15),scattering:vec3(0.01),phase:min(f.pixelSpan,0.5)}}
}
material Dust blend {
  surface(f){return Surface{normal:f.normal,particle:true,albedo:vec3(0.3),opacity:0.45}}
}
material Water medium deep {
  surface(f){return Medium{normal:f.normal,scattering:vec3(0.07),absorption:vec3(0.3)}}
}
sky(_d)`)
    .replace('    draw Cell with Lens',`    draw Cell with Core at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(-1.8,1.8,0.4))
    draw s.Panel with Dust at transform(vec3(-1.9,0.0,6.0),yaw(180deg),vec3(0.35,1.2,1.0))
    draw s.Panel with Water at transform(vec3(-2.3,0.0,8.0),yaw(180deg),vec3(0.4,1.2,1.0))
    draw Cell with Lens`);
  const c=focus(mixed);
  assert.ok(c.proof.ok,JSON.stringify(c.diags.json()));
  const f=c.report.rayPlan.features;
  assert.ok(!f.pairedProbes&&f.solarCaustics&&f.deep&&f.scatter&&f.particle&&f.gradients);
  await openPages(320,{mixed:webPage(c)},open=>open('mixed',async p=>{
    assert.equal((await shot(p)).faces,32);
    for(const [key,k] of [[null,.1],['Digit1',0],['Digit2',-.1]]){
      if(key)await press(p,key);
      const image=await linearFrame(p,crop);
      checkLinear(t,image,(x,y)=>reference(x,y,{k}),{nested:k},image.hdr.length);
    }
  }));
});

test('07.03 an independent light and emission survive the solar solve and device recovery',async t=>{
  const layered=source.replace('albedo:vec3(0.5','glow:vec3(0.03,0.02,0.01),albedo:vec3(0.5')
    .replace('  grade{','  light{at:vec3(-1.0,0.0,8.0),color:vec3(4.0,2.0,1.0),radius:10.0}\n  grade{');
  await openPages(320,{live:page(layered)},open=>open('live',async p=>{
    const on=await linearFrame(p,crop);
    await press(p,'KeyS');
    const off=await linearFrame(p,crop),unbent=await shot(p);
    await press(p,'Digit4');
    const noSun=await shot(p);
    for(const k of ['hdr','rgba'])assert.equal(unbent[k],noSun[k]);
    let at=0,max=0;
    for(let y=crop[1];y<crop[3];y++)for(let x=crop[0];x<crop[2];x++){
      const rgb=reference(x,y,{k:.1});
      for(let i=0;i<3;i++,at++){
        assert.ok(off.hdr[at]>[.03,.02,.01][i]+.005);
        max=Math.max(max,Math.abs(on.hdr[at]-off.hdr[at]-rgb[i]));
      }
    }
    assert.ok(max<.001);
    await press(p,'KeyR','Space');
    const before=await shot(p);
    const clock=await p.ev('(async()=>{window.savedFocus=await wl.world.snapshot();return savedFocus.clock.clock;})()');
    assert.ok(clock>0);
    await p.ev('wl.renderer.device.destroy()');
    assert.ok(await p.until('wl.recovered===1',15000));
    await p.settle();
    const after=await p.ev('('+frame+')(0,320,1)');
    // The renderer metrics start a new interval when it is mounted.
    // Compare the simulation clock and the complete WL state separately.
    for(const k of ['state','faces','hdr','rgba'])assert.equal(after[k],before[k]);
    assert.equal(await p.ev('wl.world.snapshot().then(s=>s.clock.clock)'),clock);
    await press(p,'Digit1');
    assert.notEqual((await p.ev('('+frame+')(0,320,1)')).hdr,before.hdr);
    await p.ev('wl.world.restore(savedFocus)');
    const restored=await p.ev('('+frame+')(0,320,1)');
    for(const k of Object.keys(before))assert.equal(restored[k],before[k]);
    t.diagnostic(JSON.stringify({isolatedSolarError:max,channels:at,recovery:before,clock,
      mountedTicks:after.ticks,restoredTicks:restored.ticks}));
  }));
});

test('07.03 a displaced triangle with opposed normals keeps the geometric crossing',async t=>{
  // Rotate the slab by a half turn without rotating its vertex normals.
  // At pixel x=160 the tilted normal happens to agree with the flat one.
  // The derivative there still has to follow the geometric override.
  const reverse=source.replace('Cell {crease','Cell {displaced(5.0,0.0);crease')
    .replace('Lens medium two_sided {','Lens medium two_sided {\n  displace(v){return vec3(0.0,-2.0*v.world.y,-2.0*(v.world.z-7.0))}')
    .replace('if n.z>0.5','if n.z < -0.5')
    .replace('vec2(f.world.x-3.0-f.tint.y,f.world.y)','vec2(f.world.x-3.0-0.01555111,0.0)')
    .replace('vec3(slope,1.0)','vec3(slope,-1.0)');
  assert.ok(focus(reverse).report.rayPlan.features.solarDifferentials);
  await openPages(320,{live:page(reverse),probes:page(reverse,{lowering:{}})},
    open=>open('live',a=>open('probes',async b=>{
      assert.deepEqual(await shot(a),await shot(b));
      const image=await linearFrame(a,crop);
      checkLinear(t,image,(x,y)=>reference(x,y),{displaced:true},image.hdr.length);
    })));
});

test('07.03 extra starts do not count an ill-conditioned single connection twice',async t=>{
  const f=await import('./focus-degenerate.mjs');
  const pages={one:page(f.single),many:page(f.source),general:page(f.source,{general:true,lowering:{analytic:true}})};
  let base;
  await openPages(320,pages,async open=>{
    for(const id of Object.keys(pages))await open(id,async p=>{
      const image=await linearFrame(p,f.crop);
      checkLinear(t,image,f.reference,{id},image.hdr.length);
      if(!base)base=image.hdr;
      else assert.deepEqual(image.hdr,base);
      if(id!=='one'){
        const neighbours=await linearFrame(p,[161,20,164,26]);
        checkLinear(t,neighbours,f.reference,{id,neighbours:true},neighbours.hdr.length);
      }
    });
  });
});

test('07.03 only one straight term mixes with all three refracted branches',async()=>{
  const {entry,crop}=await import('./focus-roots-reference.mjs');
  const {readFileSync}=await import('node:fs');
  const code=readFileSync(entry,'utf8');
  const pages={},shots=[];
  for(const strength of [0,.5,1]){
    const text=code.replace('caustics:1.0','caustics:'+strength.toFixed(1));
    pages[strength]=page(text,{entry});
  }
  await openPages(320,pages,async open=>{
    for(const k of [0,.5,1])await open(String(k),async p=>{
      const series=[];
      for(const code of ['Digit0','Digit1','Digit2','Digit3']){
        await press(p,code);
        series.push(...(await linearFrame(p,crop)).hdr);
      }
      shots.push(series);
    });
  });
  const [straight,half,full]=shots;
  assert.ok(full[0]>2*straight[0]);
  assert.ok(half.every((v,i)=>Math.abs(v-(full[i]+straight[i])*.5)<.001));
});

test('07.03 a direct miss through empty air respects the stop and brushed receiver',async()=>{
  const text=source.replace('rayMediumDepth:1','rayMediumDepth:1,raySunPaths:9')
    .replace('albedo:vec3(0.5','anisotropy:0.5,tangent:vec3(1.0,0.0,0.0),albedo:vec3(0.5');
  const a=focus(text);
  assert.ok(a.meta.rayShader.includes('if(nl<=0.){return 0.;}'));
  const pages={pair:webPage(a),loop:page(text,{general:true,lowering:{analytic:true}}),
    single:page(text.replace('raySunPaths:9','raySunPaths:1'))};
  const region=[156,86,164,94];
  let direct;
  await openPages(320,pages,async open=>{
    for(const k of Object.keys(pages))await open(k,async p=>{
      await press(p,'KeyG');
      const clear=await linearFrame(p,region);
      assert.ok(clear.hdr.every(v=>Number.isFinite(v)&&v>0));
      if(!direct)direct=clear.hdr;
      else assert.deepEqual(clear.hdr,direct);
      await press(p,'Digit9');
      const stopped=await linearFrame(p,region);
      assert.ok(stopped.hdr.every(v=>v===0));
    });
  });
});
