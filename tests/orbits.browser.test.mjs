import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {png} from '../src/image.mjs';
import {diff} from './browser.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const file=new URL('../examples/orbits/main.wl',import.meta.url);
const digest=b=>createHash('sha256').update(b).digest('hex');
const full=[0,0,320,180];
const press=async(p,key)=>{await p.key(key,true);await p.key(key,false);};
const settle=p=>p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');

// Project every particle independently through the unfolded mirror.
// The cloud contributes additively. Subtract a frame with zero opacity
// so the procedural surface, background and specular response cancel.
function reference(points,lights,sizes,on,off){
  const width=320,height=180,n=width*height;
  const focus=90/Math.tan(.76/2),image=new Float64Array(n*3);
  const depth=new Float64Array(n).fill(Infinity);
  let margin=0;
  for(let i=0;i<n;i++){
    const x=(i%width-159.5)/focus,y=(89.5-Math.floor(i/width))/focus;
    const a=1+x*x+y*y,b=.52*x+.12*y+8.646;
    const distance=Math.sqrt(Math.max(0,.52**2+.12**2+8.646**2-b*b/a));
    // Approximate the 64x32 indexed sphere by its inscribed/circumscribed
    // radii. Ignore the narrow silhouette where their visibility differs.
    if(Math.abs(distance-1.84)<.012){depth[i]=NaN;margin++;continue;}
    if(distance<1.84)depth[i]=b/a-Math.sqrt((1.84**2-distance**2)/a);
  }
  let blocked=0,near=0;
  for(let i=0;i<4096;i++){
    const z=points[4*i+2]+1.996;
    const cx=160+focus*points[4*i]/z,cy=90-focus*points[4*i+1]/z;
    const r=sizes[i];
    assert.ok(r>1&&z>4);
    for(let y=Math.max(0,Math.floor(cy-r));y<Math.min(height,cy+r);y++){
      for(let x=Math.max(0,Math.floor(cx-r));x<Math.min(width,cx+r);x++){
        const ixy=y*width+x,d=Math.hypot(x+.5-cx,y+.5-cy)/r;
        if(d>=1||Number.isNaN(depth[ixy]))continue;
        if(z>=depth[ixy]){blocked++;continue;}
        if(Number.isFinite(depth[ixy]))near++;
        const u=Math.min(1,(1-d)/.8),alpha=lights[4*i+3]*u*u*(3-2*u);
        for(let k=0;k<3;k++)image[3*ixy+k]+=alpha*lights[4*i+k];
      }
    }
  }
  let channels=0,total=0,sum=0,max=0,lit=0;
  for(let i=0;i<n;i++)if(!Number.isNaN(depth[i]))for(let k=3*i;k<3*i+3;k++){
    const error=Math.abs(on.hdr[k]-off.hdr[k]-image[k]);
    if(image[k]>.05)lit++;
    total+=image[k];sum+=error;max=Math.max(max,error);channels++;
  }
  return {margin,blocked,near,channels,lit,mean:sum/channels,relative:sum/total,max};
}

test('Tides reflects live frame kernels, depth tests both halves of the orbit and replays exactly',async t=>{
  const run=await harness(t);
  await run(file,async(p,read)=>{
    const tick=n=>p.ev('wl.step('+n+')');
    const key=async code=>{await press(p,code);await tick(1);};
    const frame=()=>linearFrame(p,full);
    const hash=async()=>digest(await p.pixels());
    // Reset and pause in a single step for the release comparison.
    // The independent projection test retains its original one-tick pose.
    const start=async(ticks=1)=>{
      await press(p,'KeyR');
      if(ticks)await tick(ticks);
      await key('Space');await key('KeyH');
      assert.equal(await p.ev('wl.state("main.frame")'),ticks);
      return frame();
    };
    const initial=digest((await start(0)).rgba);
    const on=await start(),first=digest(on.rgba);
    assert.notEqual(first,initial);
    await tick(13);
    assert.equal(await hash(),first);
    await key('KeyC');
    const off=await frame();
    await key('KeyC');
    assert.equal(await hash(),first);
    const stats=await p.ev(`(()=>{
      const c=wl.world.cinema.stats;
      return {faces:c.rayTriangles,points:c.rayCloudPrimitives,downloaded:wl.world.compute.stats.downloaded};
    })()`);
    assert.deepEqual(stats,{faces:3972,points:4096,downloaded:0});
    // Only this explicit test oracle downloads the three buffers once.
    const metric=reference(await read('points'),await read('lights'),await read('sizes'),on,off);
    t.diagnostic(JSON.stringify({stats,metric,initial,first}));
    assert.ok(metric.channels>170000&&metric.lit>5000&&metric.blocked>1000&&metric.near>1000);
    assert.ok(metric.mean<.0001&&metric.relative<.001&&metric.max<.025,JSON.stringify(metric));
    assert.equal(await p.ev('wl.world.compute.stats.downloaded'),4096*36);
    const changes=[];
    for(const code of ['KeyP','KeyB','KeyD']){
      await key(code);
      const image=await p.pixels();
      assert.notEqual(digest(image),first);
      changes.push({code,...diff(image,on.rgba)});
      if(code==='KeyB')assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),4);
      await key(code);
      assert.equal(await hash(),first);
    }
    for(const [kind,x,y] of [['mousePressed',160,90],['mouseMoved',188,60],['mouseReleased',188,60]]){
      await p.mouse(kind,x,y,{button:'left',buttons:kind==='mouseReleased'?0:1});
      await settle(p);await tick(1);
    }
    const turned=await hash();
    assert.notEqual(turned,first);
    await p.mouse('mouseWheel',160,90,{deltaX:0,deltaY:126});
    await settle(p);await tick(1);
    assert.notEqual(await hash(),turned);
    const animate=async()=>{
      assert.equal(digest((await start()).rgba),first);
      await key('Space');await tick(83);
      return hash();
    };
    const animated=await animate();
    assert.notEqual(animated,first);
    assert.equal(await animate(),animated);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors,wl.lost,wl.world.compute.stats.downloaded]'),[null,[],0,4096*36]);
    t.diagnostic(JSON.stringify({changes,turned,animated}));
  });
});

test('Tides offline release responds to real keys, pauses and resumes',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev("location.protocol==='file:'&&!wl.prog&&!wl.step"));
    const capture=async code=>{
      if(code)await press(p,code);
      await settle(p);
      return digest(png(await p.shot()).rgba);
    };
    // Do not count wall time between the two real keyboard events as
    // simulation steps. Once resumed, the ordinary frame kernels run.
    await p.ev('wl.world.pause()');
    await press(p,'KeyR');await press(p,'Space');
    await p.ev('wl.world.resume()');
    const paused=await capture('KeyH');
    assert.equal(await capture(),paused);
    const hashes=[paused];
    for(const code of ['KeyB','KeyC','KeyP','KeyD']){
      hashes.push(await capture(code));
      assert.equal(await capture(code),paused);
    }
    assert.equal(new Set(hashes).size,hashes.length);
    const resumed=await capture('Space');
    assert.notEqual(resumed,paused);
    assert.ok(await p.ev("document.getElementById('trap').hidden"));
    t.diagnostic(JSON.stringify({hashes,resumed}));
  },true);
});
