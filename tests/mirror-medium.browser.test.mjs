import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-medium.wl',import.meta.url);
const region=[104,54,216,126];
const count=(region[2]-region[0])*(region[3]-region[1])*3;
const clear=[0,0,0];
const defaults={animate:false,tilt:.29,slide:0,ior:1.5,thickness:.95,absorption:[.52,.18,.035],gain:1,bypass:false};

// An unfolded camera sees the tilted pane from z = -2 + .004. Resolve
// incident and transmitted unit vectors in the pane's tangent frame in
// double precision. No renderer intersections, mesh data or reference pixels.
function reference(x,y,{tilt,slide,ior,thickness,absorption,gain,bypass,film=0,cap=2}){
  const u=(x-159.5)/180,v=(89.5-y)/180;
  let tx=u*15.996,ty=v*15.996,path=0,power=gain;
  if(!bypass){
    const c=Math.cos(tilt),s=Math.sin(tilt),norm=Math.hypot(u,v,1);
    const ci=(u*s+c)/norm;
    const entry=10.996*c/(u*s+c);
    const px=u*entry,py=v*entry,pz=entry-1.996;
    assert.ok(ci>0&&pz>2&&pz<14);
    assert.ok(Math.abs(px/c)<5&&Math.abs(py)<3,'glass edge in reference region');

    // Snell's law conserves both tangential components scaled by index.
    const a=(u*c-s)/(norm*ior),b=v/(norm*ior);
    const ct=Math.sqrt(1-a*a-b*b);
    const dx=a*c+ct*s,dz=-a*s+ct*c;
    assert.ok(ct>0&&dz>0);
    // The path ends at the first physical target or prescribed optical
    // depth. Past a thickness cap the ray is parallel to its incident line.
    const toTarget=(14-pz)/dz;
    path=thickness>0?Math.min(toTarget,thickness/ct):toTarget;
    const rest=14-(pz+path*dz);
    tx=px+path*dx+rest*u;
    ty=py+path*b+rest*v;

    // Unpolarized power transmission at a single air/material interface.
    // There is no illumination or reflected energy in the black environment.
    const rs=(ci-ior*ct)/(ci+ior*ct),rp=(ior*ci-ct)/(ior*ci+ct);
    power*=1-(rs*rs+rp*rp)/2;
  }
  const a=.5-(tx-slide)/17,b=.5-ty/10;
  assert.ok(a>0&&a<1&&b>0&&b<1,'emitter edge in reference region');
  const rgb=[.08+.8*a,.04+.92*b,.5+.31*Math.cos(2*Math.PI*(3*a+b))];
  const transmitted=rgb.map((channel,k)=>channel*power*Math.exp(-path*absorption[k]));
  if(!film)return transmitted;

  // An additional thin filter stands either before the entire slab or
  // behind it. Transmission to a downstream filter includes both losses.
  const front=film===6,wx=front?7.996*u:tx-u,wy=front?7.996*v:ty-v;
  const uvX=.5-wx/(front?6:12);
  assert.ok(uvX>0&&uvX<1&&Math.abs(wy)<(front?2:3.5));
  const alpha=.28+.4*uvX,ink=[.91,.07,.28];
  if(cap===1)return front?ink.map(c=>alpha*c):[0,0,0];
  return transmitted.map((c,k)=>{
    const visibility=front?1:power/gain*Math.exp(-path*absorption[k]);
    return (1-alpha)*c+alpha*ink[k]*visibility;
  });
}

function compare(t,frame,options,release=false){
  checkLinear(t,frame,(x,y)=>reference(x,y,options),{options,release},count);
}
async function render(t,p,patch={}){
  const options={...defaults,...patch};
  await p.ev('wl.io.write('+JSON.stringify(options)+');wl.step(1)');
  const frame=await linearFrame(p,region);
  assert.deepEqual(await p.ev('[wl.world.cinema.stats.rayTriangles,wl.renderer.errors]'),
    [options.bypass?4:6,[]]);
  compare(t,frame,options);
  return frame;
}

// All non-mirror vertices lie at Z>2. Even at arbitrary yaw the glass
// spans at most Z=9±5. Conservative bounding spheres can still be submitted.
// Check actual primary visibility over the full image, independent of draw count.
async function verifyHidden(p){
  await p.ev('wl.world.cinema.set({reflection:0})');
  const hidden=await p.pixels();
  assert.equal(hidden.length,320*180*4);
  for(let i=0;i<hidden.length;i+=4)assert.equal(hidden[i]|hidden[i+1]|hidden[i+2],0);
  await p.ev('wl.world.cinema.set({reflection:1})');
}

test('07.03 mirror resolves an off-camera medium, refraction, optical thickness and spectral attenuation',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    const baseline=await render(t,p);
    await verifyHidden(p);
    const empty=await render(t,p,{bypass:true});
    const matched=await render(t,p,{ior:1,absorption:clear});
    // Index-matched, lossless material must leave the image unchanged,
    // including at oblique incidence. Allow one half-float rounding step.
    for(const [i,c] of empty.hdr.entries())assert.ok(Math.abs(c-matched.hdr[i])<.0005);
    for(const patch of [
      {ior:1},{ior:1.33},{ior:2.2},{absorption:clear},{absorption:[.01,.35,1.24]},
      {thickness:.08},{thickness:1.85},
      {tilt:0},{tilt:-.43,thickness:0,ior:1.8,absorption:clear},
      {tilt:.43,thickness:1.6,slide:.62},{slide:-.91},{gain:.38}
    ]){
      const frame=await render(t,p,patch);
      assert.ok(!frame.rgba.equals(baseline.rgba),JSON.stringify(patch));
    }
    // A receiver immersed before a finite cap sees exactly the same
    // optical path as in an uncapped volume.
    const uncapped=await render(t,p,{thickness:0});
    const immersed=await render(t,p,{thickness:12.5});
    assert.deepEqual(immersed.hdr,uncapped.hdr);
    await p.ev('wl.io.write('+JSON.stringify({...defaults,animate:true})+');wl.step(60)');
    const animated=await linearFrame(p,region);
    compare(t,animated,{...defaults,animate:true,tilt:defaults.tilt+.15*Math.sin(.8),slide:.9*Math.sin(1.5)});
    assert.ok(!animated.rgba.equals(baseline.rgba));
    assert.deepEqual(await render(t,p),baseline);
  });
});

test('07.03 offline WL release changes the hidden refracting pane and chart through public inputs',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.equal(await p.ev('!wl.prog&&document.getElementById("trap").hidden'),true);
    for(const patch of [{},{tilt:-.37,slide:.82,ior:1.8,absorption:clear,thickness:0},
      {tilt:.31,slide:-.71,thickness:1.4,gain:.65,absorption:[.05,.26,.9]},{}]){
      const options={...defaults,...patch};
      await p.ev('wl.io.write('+JSON.stringify(options)+')');
      const pose=[options.tilt,options.slide,options.thickness];
      assert.ok(await p.until('wl.io.read().pose.every((x,i)=>Math.abs(x-'+JSON.stringify(pose)+'[i])<.00001)'));
      await p.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
      const shot=png(await p.shot());
      assert.deepEqual([shot.width,shot.height],[320,180]);
      compare(t,await linearFrame(p,region,shot.rgba),options,true);
    }
  },true);
});

test('07.03 a WL blend and a refracting medium share a depth-ordered layer budget',async t=>{
  const run=await harness(t);
  const code=readFileSync(file,'utf8')
    .replace('rayTriangles:6','rayTriangles:8')
    .replace('input animate:', 'input film:f32=6.0\ninput animate:')
    .replace('material Chart {',`material Film blend {
  surface(f){
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.91,0.07,0.28),opacity:0.28+0.4*f.uv.x}
  }
}
material Chart {`)
    .replace('  if !(bypass',`  let size=if film==6.0 {vec3(6.0,4.0,1.0)} else {vec3(12.0,7.0,1.0)}
  draw s.Panel with Film at transform(vec3(0.0,0.0,film),back,size)
  if !(bypass`);
  for(const cap of [1,2]){
    await run({source:code.replace('reflectionLayers:2','reflectionLayers:'+cap)},async p=>{
      const images=[];
      for(const film of [6,13,6]){
        const options={...defaults,tilt:-.41,slide:.72,gain:.76,film,cap};
        // cap is a compile-time limit. Keep it out of the public ports.
        const {cap:_,...patch}=options;
        await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
        const frame=await linearFrame(p,region);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),8);
        compare(t,frame,options);
        images.push(frame.rgba);
      }
      await verifyHidden(p);
      assert.ok(!images[0].equals(images[1]));
      assert.deepEqual(images[0],images[2]);
    });
  }
});

// Two disjoint parallel-sided slabs. The exit is parallel to the
// incoming ray, so offsets and optical depths add in screen-plane
// coordinates, independently of the order and axial placement.
test('07.03 two separate panes accumulate lateral displacements and RGB optical depths',async t=>{
  const run=await harness(t);
  const panel=(depth,angle,rgb,thickness)=>'draw s.Panel with Glass at transform(vec3(0.0,0.0,'+depth+'),yaw('+angle+')*back,vec3(10.0,6.0,1.0)) tint vec4('+rgb+','+thickness+')';
  const pane1=panel('7.0','pose.x','absorption','pose.z');
  const pane2=panel('11.0','-0.28','vec3(0.09,0.04,0.38)','0.82');
  const code=readFileSync(file,'utf8').replace('rayTriangles:6','rayTriangles:8');
  const pair=(cap,order)=>code.replace('reflectionLayers:2','reflectionLayers:'+cap)
    .replace(/draw s.Panel with Glass at .+/,order?[pane1,pane2].join('\n    '):[pane2,pane1].join('\n    '));
  const rect=[122,64,198,116];
  function expected(x,y,{ior,tilt,thickness},cap){
    if(cap===1)return clear;
    const u=(x-159.5)/180,v=(89.5-y)/180,l=Math.hypot(1,u,v);
    let tx=u*15.996,ty=v*15.996;
    const energy=[1,1,1];
    for(const [angle,w,loss] of [[tilt,thickness,defaults.absorption],[-.28,.82,[.09,.04,.38]]]){
      const sn=Math.sin(angle),cs=Math.cos(angle);
      const c=(u*sn+cs)/l;
      const k=Math.sqrt(ior*ior-1+c*c);
      const f=.5*(((c-k)/(c+k))**2+((ior*ior*c-k)/(ior*ior*c+k))**2);
      const offset=w*(1-c/k);
      tx+=offset*(sn-u*cs);ty-=offset*v*cs;
      for(let j=0;j<3;j++)energy[j]*=(1-f)*Math.exp(-loss[j]*w*ior/k);
    }
    const a=.5-tx/17,b=.5-ty/10;
    return [.08+.8*a,.04+.92*b,.5+.31*Math.cos(2*Math.PI*(3*a+b))].map((s,k)=>s*energy[k]);
  }
  for(const [cap,order] of [[2,true],[2,false],[1,true]]){
    await run({source:pair(cap,order)},async p=>{
      for(const args of [{ior:1.64,tilt:.37,thickness:1.1},{ior:1,tilt:.21,thickness:.43},{ior:2.1,tilt:-.33,thickness:.92}]){
        await p.ev('wl.io.write('+JSON.stringify({...defaults,...args})+');wl.step(1)');
        const frame=await linearFrame(p,rect);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),8);
        checkLinear(t,frame,(x,y)=>expected(x,y,args,cap),{cap,order,...args},76*52*3);
      }
    });
  }
});
