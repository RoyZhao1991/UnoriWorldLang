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
    .replace('input gain:', 'input stop:bool=false\ninput sunPower:f32=1.0\ninput gain:')
    .replace('dir:vec3(0.0,0.0,1.0),color:vec3(0.0)','dir:vec3(0.70710678,0.0,-0.70710678),color:vec3(sunPower)')
    .replace('  if !hide{','  if stop{draw s.Block with s.Lamp at transform(vec3(1.0,0.0,4.0),NO_ROTATION,vec3(0.34)) tint vec4(0.0)}\n  if !hide{');
  await run({source},async p=>{
    const read=patch=>p.ev(`(async()=>{wl.io.write(${JSON.stringify(patch)});await wl.step(1);const a=await wl.pixels();return a[4*(320*90+160)];})()`);
    const lit=decode(await read({})),blocked=decode(await read({stop:true})),dim=decode(await read({stop:false,gain:.5}));
    const bright=decode(await read({gain:1,sunPower:Math.PI}));
    // Independent isotropic GGX, correlated visibility and diffuse
    // retroreflection at the actual centre sample. Only albedo changes
    // with gain. The dielectric specular term remains when gain is zero.
    const dx=.5/180,local=-6.996*dx/3.2;
    const nv=1/Math.hypot(1,dx,dx),nl=Math.SQRT1_2;
    const vh=Math.sqrt((1+nv*nl*(1-dx))/2),nh=(nv+nl)/(2*vh);
    const a2=.8**4,d=1+nh*nh*(a2-1),g=x=>Math.sqrt(a2+(1-a2)*x*x);
    const spec=a2/(2*d*d*(nl*g(nv)+nv*g(nl)));
    const fresnel=.04+.96*(1-vh)**5,edge=2*vh*vh*.8-.5;
    const diffuse=(.1+.75*(.5+local))*(1-fresnel)*(1+edge*(1-nl)**5)*(1+edge*(1-nv)**5);
    const ref=gain=>nl*(gain*diffuse+spec*fresnel);
    t.diagnostic(JSON.stringify({lit,blocked,dim,bright,reference:[ref(1),ref(.5)]}));
    assert.ok(Math.abs(lit-ref(1))<.01);assert.ok(blocked<.002);
    assert.ok(Math.abs(dim-ref(.5))<.01);assert.equal(bright,1);
  });
});

test('07.03 mirror and raster agree on layered direct light, metal, cone angle, distance and real shadow blockers',async t=>{
  const run=await harness(t);
  const scene=new URL('../acceptance/07/lighting-reflection.wl',import.meta.url);
  await run(scene,async p=>{
    const image=async patch=>{
      await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
      return p.pixels();
    };
    const center=a=>decode(a[(90*320+160)*4]);
    const samples=[];
    for(const config of [{},{strength:1,finish:.56},{strength:0,top:0},{cone:true},{cone:false,intensity:0,sunlight:.65}]){
      const actual=await image({...config,direct:false});
      const expected=await image({direct:true});
      let max=0,codes=0,sum=0,n=0;
      for(let y=69;y<111;y++)for(let x=124;x<196;x++)for(let k=0;k<3;k++){
        const e=Math.abs(decode(actual[(320*y+x)*4+k])-decode(expected[(320*y+319-x)*4+k]));
        codes=Math.max(codes,Math.abs(actual[(320*y+x)*4+k]-expected[(320*y+319-x)*4+k]));
        max=Math.max(e,max);sum+=e;n++;
      }
      t.diagnostic(JSON.stringify({config,max,codes,mean:sum/n,center:center(actual),raster:decode(expected[(90*320+159)*4])}));
      assert.ok(center(actual)>.005);
      // The two x coordinates have independent, spatially dithered
      // output quantization. Bound differences in codes and linear mean.
      assert.ok(codes<=2&&sum/n<.0015);
      samples.push(actual);
    }
    assert.notDeepEqual(samples[0],samples[1]);
    assert.notDeepEqual(samples[2],samples[3]);
    const on={direct:false,sunlight:0,intensity:1,cone:true};
    const lit=center(await image(on));
    const turned=center(await image({obstruct:true}));
    const blocked=center(await image({obstruct:false,block:true}));
    const short=center(await image({block:false,radius:.5}));
    const restored=center(await image({radius:3}));
    t.diagnostic(JSON.stringify({lit,turned,blocked,short,restored}));
    assert.ok(lit>.05&&turned===0&&blocked===0&&short===0&&lit===restored);
  });
});

test('07.03 an off-camera receiver finds the last local light across word boundaries, through 4096 lights',async t=>{
  const run=await harness(t);
  const source=readFileSync(file,'utf8')
    .replace('cinema {','cinema {lights:"arrayLights",lightCount:"used",contact:1.0,')
    .replace('input gain:',`input count:i32=1
input blocked:bool=false
input intensity:f32=1.0
state used:i32=0
state arrayLights:[vec4;8192]=[vec4(0.0);8192]
on start {
  for i in 0..4096{
    arrayLights[2*i]=vec4(30.0+f32(i%30),1.0,5.0,0.1)
    arrayLights[2*i+1]=vec4(1.0)
  }
}
on tick(_dt){
  if used>0{arrayLights[2*used-2]=vec4(35.0,1.0,5.0,0.1)}
  used=clamp(count,0,4096)
  if used>0{
    arrayLights[2*used-2]=vec4(1.0,0.0,4.0,2.5)
    arrayLights[2*used-1]=vec4(intensity,0.0,0.0,0.0)
  }
}
input gain:`)
    .replace('albedo:vec3(0.0),glow:color,unlit:true','albedo:vec3(0.8)')
    .replace('  if !hide{','  if blocked{draw s.Block with s.Lamp at transform(vec3(0.5,0.0,4.5),NO_ROTATION,vec3(0.25)) tint vec4(0.0)}\n  if !hide{');
  await run({source},async p=>{
    const read=async patch=>{
      await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
      const px=await p.pixels();
      return decode(px[4*(90*320+160)]);
    };
    const shift=.5*6.996/180,d2=(1-shift)**2+shift**2+1;
    const expected=.8*(1-(d2/6.25)**2)**2/(Math.sqrt(d2)*(.35+d2));
    const values=[];
    for(const count of [1,32,33,64,65,1025,4096]){
      const v=await read({count});
      assert.ok(Math.abs(v-expected)<.006);
      values.push(v);
    }
    const bins=await p.ev('wl.world.cinema.stats.rayLightBins');
    assert.ok(bins>=5);
    assert.equal(await read({blocked:true}),0);
    assert.equal(await p.ev('wl.world.cinema.stats.rayLightBins'),bins);
    assert.ok(Math.abs(await read({blocked:false,intensity:.5})-expected*.5)<.006);
    assert.equal(await read({count:0}),0);
    t.diagnostic(JSON.stringify({expected,values,bins}));
  });
  // All 4096 lights are allocated. Only the final one illuminates the
  // receiver. UV gradients on the two walls exercise the shadow cone
  // while the alpha changes independently of the geometry.
  const filter=source.replace('cinema {','cinema {reflectionLayers:2,')
    .replace('input blocked:',`input alpha:f32=0.4
uniform amount:f32=0.0
material Filter blend two_sided {
  surface(f){
    let k=if f.pixelSpan>0.0 {amount} else {1.0}
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,opacity:k}
  }
}
input blocked:`)
    .replace('  if blocked{draw s.Block with s.Lamp','  amount=alpha\n  if blocked{draw s.Block with Filter');
  await run({source:filter},async p=>{
    const red=async patch=>{
      await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
      return decode((await p.pixels())[4*(90*320+160)]);
    };
    const clear=await red({blocked:false,count:4096});
    assert.ok(clear>.19);
    for(const alpha of [0,.4,.7,1,1.2,-.5]){
      const actual=await red({alpha,blocked:true}),expected=clear*(1-Math.min(1,Math.max(alpha,0)))**2;
      t.diagnostic(JSON.stringify({alpha,actual,expected}));
      assert.ok(Math.abs(actual-expected)<.005);
    }
  });
});
