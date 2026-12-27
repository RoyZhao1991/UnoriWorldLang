import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {readFileSync} from 'node:fs';

const src=readFileSync(new URL('../acceptance/07/mesh-reflection.wl',import.meta.url),'utf8');
test('07.03 rays share placed and drawn geometry outside the view and refresh only on change',async t=>{
  const run=await harness(t);
  await run({source:src},async p=>{
    const sample=patch=>p.ev(`(async()=>{
      wl.io.write({animate:false,...${JSON.stringify(patch)}});await wl.step(1);
      const data=await wl.pixels(),stats=wl.world.cinema.stats;
      const at=(x,y)=>Array.from(data.slice(4*(320*y+x),4*(320*y+x+1)));
      const coords=[];
      for(let y=0;y<180;y++)for(let x=0;x<320;x++){const i=4*(320*y+x);if(data[i+2]>data[i]+80)coords.push([x,y]);}
      const bounds=[Math.min(...coords.map(p=>p[0])),Math.max(...coords.map(p=>p[0])),Math.min(...coords.map(p=>p[1])),Math.max(...coords.map(p=>p[1]))];
      return {bounds,len:data.length,tri:stats.rayTriangles,builds:stats.rayBuilds,visible:wl.stats().views[0].instances,
        center:at(160,90),top:at(160,65),side:at(185,90),errors:wl.renderer.errors};
    })()`);
    const initial=await sample({}),same=await sample({}),rotate=await sample({turn:Math.PI/2}),
      move=await sample({shift:3}),dark=await sample({shift:0,gain:0}),hide=await sample({enabled:false});
    t.diagnostic(JSON.stringify({initial,same,rotate,move,dark,hide}));
    const red=px=>px[0]>px[2]+80,blue=px=>px[2]>px[0]+80;
    assert.deepEqual(initial,same);assert.equal(initial.tri,64);
    assert.equal(move.visible,1,'only the reflector remains in the primary view list');
    // 180 px focal distance, mirrored cylinder 5 units from the virtual camera.
    for(const [box,expected] of [[initial.bounds,[147,172,52,127]],[rotate.bounds,[122,197,77,102]]])
      box.forEach((n,i)=>assert.ok(Math.abs(n-expected[i])<=1));
    assert.ok(initial.tri>24&&blue(initial.center)&&blue(initial.top)&&red(initial.side));
    assert.ok(blue(rotate.center)&&blue(rotate.side)&&red(rotate.top));
    assert.ok(red(move.center)&&red(hide.center)&&dark.center[2]<15);
    assert.equal(hide.tri,12);assert.deepEqual(hide.errors,[]);
    assert.equal(hide.builds,initial.builds+4);
  });
});
test('07.03 capacity failure is explicit before a clipped scene can be rendered',async t=>{
  const run=await harness(t);
  await run({source:src.replace('rayTriangles:128','rayTriangles:12').replace('enabled:bool=true','enabled:bool=false')},async p=>{
    await assert.rejects(p.ev('wl.world.cinema.geometry([])'),/WL radiance owns/);
    await assert.rejects(p.ev('wl.io.write({enabled:true,animate:false});wl.step(1);wl.pixels()'),/cinema.rayTriangles limit 12/);
    await assert.rejects(p.ev('wl.pixels()'),/cinema.rayTriangles limit 12/);
    assert.equal(await p.ev('wl.io.write({enabled:false});wl.step(1);wl.pixels().then(()=>wl.world.cinema.stats.rayTriangles)'),12);
  });
});

test('07.02 offscreen emission moves, is occluded and persists across a camera change',async t=>{
  const run=await harness(t);
  await run(new URL('../acceptance/07/mesh-indirect.wl',import.meta.url),async p=>{
    const sample=patch=>p.ev(`(async()=>{
      wl.io.write(${JSON.stringify(patch)});await wl.step(1);const a=await wl.pixels();
      let r=0,b=0;
      for(let y=74;y<106;y++)for(let x=144;x<176;x++){let i=4*(320*y+x);r+=a[i];b+=a[i+2];}
      return [r/1024,b/1024];
    })()`);
    const a=await sample({}),b=await sample({cameraX:.35}),c=await sample({stop:true}),
      d=await sample({stop:false,offset:90}),e=await sample({offset:0,power:0}),f=await sample({power:3,cameraX:0});
    t.diagnostic(JSON.stringify({on:a,angle:b,blocked:c,away:d,off:e,replay:f}));
    for(const [r,blue] of [a,b])assert.ok(r>140&&r>blue+60);
    assert.ok(Math.abs(a[0]-b[0])<10);
    for(const [r] of [c,d,e])assert.ok(r<3);
    assert.deepEqual(a,f);assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});

test('a rejected light edit cannot leave stale secondary transforms on the next valid frame',async t=>{
  const run=await harness(t);
  const source=src.replace('cinema {','state lamps:[vec4;2]=[vec4(0.0);2]\ninput used:i32=0\ncinema {lights:"lamps",lightCount:"used",');
  await run({source},async p=>{
    const sample=patch=>p.ev(`(async()=>{
      wl.io.write({animate:false,...${JSON.stringify(patch)}});await wl.step(1);
      const data=await wl.pixels();const i=4*(90*320+160);
      return [data[i],data[i+2],wl.world.cinema.stats.rayBuilds];
    })()`);
    const start=await sample({});assert.ok(start[1]>start[0]+80);
    await assert.rejects(sample({shift:3,used:2}),/cinema.lightCount 2 outside/);
    const end=await sample({used:0});assert.ok(end[0]>end[1]+80);
    assert.equal(end[2],start[2]+1);
  });
});
