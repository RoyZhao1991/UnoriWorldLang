import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const scene=name=>readFileSync(new URL('../acceptance/07/'+name+'.wl',import.meta.url),'utf8');
const digest=data=>createHash('sha256').update(data).digest('hex');
const hashes=frame=>({hdr:digest(new Float32Array(frame.hdr)),display:digest(frame.rgba)});
async function take(p,values,rect){
  await p.ev('wl.io.write('+JSON.stringify(values)+');wl.step(1)');
  const frame=await linearFrame(p,rect);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return frame;
}

// The silver surface at Z=0 sends the camera rays towards +Z. Unfolding
// the camera around the same plane preserves the optical path, but reverses
// image X. Direct shading uses raster derivatives and the primary DFG table.
const crop=[104,58,216,122];
function compare(t,mirror,direct,details){
  let max=0,sum=0,n=0,codes=0;
  const [x0,y0,x1,y1]=crop;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)for(let k=0;k<3;k++){
    const index=((y-y0)*(x1-x0)+x1-1-x)*3+k;
    const delta=Math.abs(mirror.hdr[n++]-direct.hdr[index]);
    max=Math.max(max,delta);
    sum+=delta;
    codes=Math.max(codes,Math.abs(mirror.rgba[(y*320+x)*4+k]-direct.rgba[(y*320+319-x)*4+k]));
  }
  t.diagnostic(JSON.stringify({...details,n,max,mean:sum/n,codes,mirror:hashes(mirror),direct:hashes(direct)}));
  assert.equal(n,112*64*3);
  assert.ok(max<.002&&sum/n<.00055&&codes<=2);
}

test('07.03 curved deep shading follows the unfolded camera under the rotating light probe',async t=>{
  const run=await harness(t);
  const base=scene('mirror-environment')
    .replace('rayMaterials:true','rayMaterials:true,rayMedia:true')
    .replace('reflectionLayers:1','reflectionLayers:2')
    .replace(/material Sample\{[^]*?\nsky\(/,`material Sample medium deep {
  surface(f){
    let n=normalize(vec3(0.19*sin(7.0*f.world.x),0.23*cos(4.0*f.world.y),-1.0))
    return Medium{normal:n,ior:1.47,rough:0.19,slope_variance:0.003,
      scattering:vec3(0.15,0.10,0.3),absorption:vec3(0.36,0.6,0.08),phase:0.2,foam:0.07}
  }
}
sky(`);
  const disabled=base.replace('rayEnvironment:true','rayEnvironment:false');
  const cases={
    implicit:base,
    explicit:base.replace('foam:0.07','foam:0.07,pixel_variance:0.003'),
    plane:base.replace('normal:n','normal:f.normal'),
    disabled,
    // Without the probe, the same DFG still attenuates sunlight scattered
    // by material with nonunit IOR. Keep the sun path clear of the mirror.
    sunlight:disabled.replace('foam:0.07','foam:0.07,pixel_variance:0.003')
      .replace(/  sun\{.*\}/,'  sun{dir:vec3(1.0,0.0,-1.0),color:vec3(0.7,1.2,0.9),ambient:0.0}')
  };
  const modes=new Set();
  for(const [mode,source] of Object.entries(cases)){
    await run({source},async p=>{
      const responses=new Set();
      for(const change of mode==='sunlight'?[{}]:[{},{gain:.41,azimuth:.89},{flat:true}]){
        const settings={animate:false,chart:true,gain:1,flat:false,azimuth:0,...change};
        const mirror=await take(p,{...settings,direct:false},crop);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),4);
        const direct=await take(p,{...settings,direct:true},crop);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),2);
        assert.ok(direct.hdr.some(v=>v>.01));
        if(mode==='disabled'){
          assert.ok(mirror.hdr.every(v=>v===0));
          t.diagnostic(JSON.stringify({mode,change,mirror:hashes(mirror),direct:hashes(direct)}));
        }else{
          assert.ok(mirror.hdr.some(v=>v>.01));
          compare(t,mirror,direct,{mode,change});
          responses.add(hashes(mirror).hdr);
        }
      }
      if(mode!=='disabled'&&mode!=='sunlight'){
        assert.equal(responses.size,3);
        modes.add(responses.values().next().value);
      }
    });
  }
  assert.equal(modes.size,3);
});

// Keep the GPU-driven phase and position of the last live light in the
// table fixture. An optically deep surface at Z=4 receives either backlight
// from that point or a front-facing sun. In both cases a finite RGB filter
// covers the light path of the entire crop and misses every camera ray.
const table=scene('mirror-particle-table')
  .replace(/fn suspended\([^]*?\nsky\(/,`material Mist medium deep {
  surface(f){
    return Medium{normal:f.normal,ior:1.0,rough:0.35,phase:scatter[0].x,
      scattering:vec3(0.85,0.65,0.95),absorption:vec3(0.15,0.35,0.05)}
  }
}
sky(`)
  .replace('4.0),NO_ROTATION','4.0),yaw(180deg)');
const native=table.replace('lights:"table",lightCount:"used",','');
const cases={
  table,
  point:native.replace('  grade{',`  if used>0 {light{at:vec3(1.5,0.0,5.5),radius:5.0,color:vec3(12.0,8.0,4.0)*power}}
  grade{`),
  sun:native.replace('dir:vec3(0.0,0.0,1.0),color:vec3(0.0)','dir:vec3(1.0,0.0,-1.0),color:vec3(0.7,0.58,0.43)*power')
    .replace('4.6),yaw(180deg)','3.4),NO_ROTATION')
};
function reference(x,y,{kind,count,bias,power,filter}){
  const u=(x-159.5)/180,v=(89.5-y)/180;
  const norm=Math.hypot(u,v,1);
  const k=bias*(1.55-.55*bias*bias);
  const phase=cosine=>(1-k*k)/Math.max(.001,1-k*cosine)**2;
  let path,color;
  if(kind==='sun'){
    const nl=Math.SQRT1_2;
    const diffuse=.25*nl*phase((u-1)*nl/norm)/(1+1/(norm*nl));
    color=[.7,.58,.43].map(value=>value*diffuse);
    path=.35/nl;
  }else{
    if(!count)return [0,0,0];
    const a=1.5-5.996*u,b=-5.996*v;
    const r=Math.hypot(a,b,1.5);
    const source=.125*phase((a*u+b*v+1.5)/(norm*r))*(1-(r/5)**4)**2/(r*r+.35);
    color=[12,8,4].map(value=>value*source);
    path=.35*r/1.5;
  }
  return color.map((c,i)=>power*c*[.85,.65,.95][i]*Math.exp(-(filter?path:0)*[.1,1,2.5][i]));
}

test('07.03 deep media receive RGB shadows from sunlight, a point light and a 4096-light table',async t=>{
  const run=await harness(t);
  const toggle=async p=>{await p.key('Space',true);await p.key('Space',false);};
  const lit={};
  for(const [kind,source] of Object.entries(cases)){
    await run({source},async p=>{
      async function check(count=4096,filter=false,bias=.4,power=1){
        const options={kind,count,filter,bias,power};
        const frame=await take(p,{count,bias,power},[153,82,167,98]);
        const hash=hashes(frame);
        checkLinear(t,frame,(x,y)=>reference(x,y,options),{...options,...hash},14*16*3);
        return hash;
      }
      const initial=await check();
      if(kind==='table'){
        for(const count of [1,31,32,33,63,64,65,1024])assert.deepEqual(await check(count),initial);
        const dark=await check(0);
        assert.notDeepEqual(initial,dark);
        assert.deepEqual(await check(4096,false,.4,0),dark);
      }
      await toggle(p);
      const shadow=await check(4096,true);
      assert.notEqual(initial.hdr,shadow.hdr);
      assert.notEqual((await check(4096,true,-.35)).hdr,shadow.hdr);
      await toggle(p);
      assert.deepEqual(await check(),initial);
      lit[kind]={initial,shadow};
    });
  }
  assert.deepEqual(lit.table,lit.point);
});
