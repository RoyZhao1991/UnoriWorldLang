import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {readFileSync} from 'node:fs';
const file=new URL('../acceptance/07/surface-reflection.wl',import.meta.url);
const decode=code=>{
  const s=code/255;
  return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
};
test('07.03 evaluates a WL surface at the reflected intersection using UVs, ray direction, tint, local position and a live uniform',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    const frame=async patch=>{
      await p.ev(`wl.io.write(${JSON.stringify(patch)});wl.step(1)`);
      const a=await p.pixels();
      const info=await p.ev('({drawn:wl.stats().views[0].instances,builds:wl.world.cinema.stats.rayBuilds,errors:wl.renderer.errors})');
      assert.deepEqual(info.errors,[]);
      assert.equal(info.drawn,1);
      return {...info,a};
    };
    const check=({a},{gain=1,shift=0,blue=.7,hide=false}={})=>{
      let worst=0,total=0,n=0;
      // Intersect the reflected pinhole ray with the card at z=5. The
      // origin bias pulls the five-unit outgoing segment forward by .004.
      for(let y=69;y<111;y++)for(let x=124;x<196;x++){
        const dx=(x-159.5)/180,dy=(89.5-y)/180;
        const local=(shift-6.996*dx)/3.2,view=-dx/Math.hypot(dx,dy,1);
        const rgb=hide?[0,0,0]:[.1+.75*(.5+local),.1+.75*(.5-6.996*dy/1.8),(.5+local*.25+view*.35)*blue];
        for(let k=0;k<3;k++){
          const e=Math.abs(decode(a[4*(320*y+x)+k])-rgb[k]*gain);
          worst=Math.max(worst,e);total+=e;n++;
        }
      }
      t.diagnostic(JSON.stringify({gain,shift,blue,hide,worst,mean:total/n,n}));
      assert.ok(worst<.012);assert.ok(total/n<.002);
    };
    const initial=await frame({});check(initial);
    const dim=await frame({gain:.5});check(dim,{gain:.5});assert.equal(dim.builds,initial.builds);
    const change={gain:1,blue:.24,shift:.12};
    const moved=await frame(change);check(moved,change);assert.equal(moved.builds,initial.builds+1);
    check(await frame({hide:true}),{hide:true});
    assert.deepEqual((await frame({hide:false,blue:.7,shift:0})).a,initial.a);
  });
});
test('07.03 emitted WL surface works in an offline release, including private renamed helper functions',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.equal(await p.ev('!wl.prog && document.getElementById("trap").hidden'),true);
  },true);
});
test('07.03 traced sunlight on a reflected nonemissive material responds to its normal, intensity and a real blocker',async t=>{
  const run=await harness(t);
  const source=readFileSync(file,'utf8')
    .replace('albedo:vec3(0.0),glow:color,unlit:true','albedo:color')
    .replace('input gain:', 'input stop:bool=false\ninput gain:')
    .replace('dir:vec3(0.0,0.0,1.0),color:vec3(0.0)','dir:vec3(0.70710678,0.0,-0.70710678),color:vec3(3.14159265)')
    .replace('  if !hide{','  if stop{draw s.Block with s.Lamp at transform(vec3(1.0,0.0,4.0),NO_ROTATION,vec3(0.34)) tint vec4(0.0)}\n  if !hide{');
  await run({source},async p=>{
    const read=patch=>p.ev(`(async()=>{wl.io.write(${JSON.stringify(patch)});await wl.step(1);const a=await wl.pixels();return a[4*(320*90+160)];})()`);
    const lit=decode(await read({})),blocked=decode(await read({stop:true})),dim=decode(await read({stop:false,gain:.5}));
    t.diagnostic(JSON.stringify({lit,blocked,dim}));
    assert.ok(Math.abs(lit-.333)<.01);assert.ok(blocked<.002);assert.ok(Math.abs(lit-2*dim)<.012);
  });
});
