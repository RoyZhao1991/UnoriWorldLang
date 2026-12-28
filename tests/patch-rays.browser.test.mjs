import test from 'node:test';
import assert from 'node:assert/strict';
import {frame,diff,stats} from './grazing-replay.mjs';
import {source,pair,build,actions} from './patch-rays.mjs';
import {openPages} from './scatter-beam.mjs';
import {press,build as resident} from './resident-rays.mjs';
import {webPage} from '../src/web.mjs';

const get=p=>p.ev('('+frame+')(0,640)');
const scaled=s=>s.replaceAll('at translate(vec3(x,lift,4.0))','at transform(vec3(x,lift,4.0),NO_ROTATION,vec3(-0.9,0.83,0.95))');
for(const negative of [false,true])test('07.03 reflected formula folds match indexed faces, negative scale '+negative,async t=>{
  const pages=pair(negative?scaled(source):source);
  await openPages(640,pages,async open=>open('patch',a=>open('mesh',async b=>{
    const results=[];
    for(const key of actions){
      if(key)for(const p of [a,b])await press(p,key);
      const x=await get(a),r=await get(b);
      for(const k of ['ticks','faces','state'])assert.equal(x[k],r[k]);
      const s=await a.ev('wl.renderer.patches');
      assert.deepEqual([s.generated,s.draws,s.raySourceBytes,s.rayReadbacks,s.rayReadbackBytes,s.indexBytes],[2,0,1092,1,1152,36]);
      const deltas={};
      for(const k of ['rgba','hdr']){
        if(x[k]===r[k])continue;
        const d=deltas[k]=stats(await diff([a,b],k),k,640);
        assert.ok(d.changed<=20&&d.ulps<=1,JSON.stringify({key,k,d}));
      }
      assert.equal(x.bytes-r.bytes,1284);
      results.push({key,faces:x.faces,state:x.state,hdr:x.hdr,rgba:x.rgba,deltas});
      if(!key)await a.ev('wl.world.snapshot().then(v=>{window.before=v})');
    }
    assert.deepEqual(results.map(r=>r.faces),[14,14,14,14,14,8,2,8,14,14,14,14]);
    assert.ok(new Set(results.map(r=>r.rgba)).size>=9);
    await press(a,'KeyA','KeyV');
    assert.equal((await get(a)).faces,8);
    await a.ev('wl.world.restore(window.before);true');
    const returned=await get(a);
    for(const k of ['rgba','hdr','state','faces'])assert.equal(returned[k],results[0][k]);
    assert.equal(await a.ev('wl.renderer.patches.rayReadbacks'),1);
    t.diagnostic(JSON.stringify({negative,results}));
  })));
});

const wave=`use s from "std/stock"
program "curvature" {tick_rate:60hz,aspect:1.7777778,lod_px:0.001}
universe {adaptive:false}
cinema {reflection:"scene",rayTriangles:4096,curve:"linear"}
patch Wave(u,v){return vec3(1.5-3.0*u,3.0*v-1.5,0.48*cos(360deg*u))}
material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.04}}}
material Chart {
 surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,
   glow:vec3(f.uv,0.5+0.4*f.normal.x)}}
}
state direct:bool=false
on key "KeyD" down {direct=!direct}
sky(_d){return vec3(0.0)}
world {
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0)) radiance vec3(0.0)
  place Wave with Chart at translate(vec3(0.0,0.0,4.0))
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0,0.0,if direct {4.0}else{0.0}),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;

test('07.03 a curved GPU grid agrees with continuous UV and normal predictions and shares the main-view allocation',async t=>{
  const c=build(wave),grid=c.meta.meshes[c.meta.rayPatches[0]].grids[0];
  await openPages(640,{wave:webPage(c)},open=>open('wave',async p=>{
    const first=await get(p),s=await p.ev('wl.renderer.patches');
    assert.equal(first.faces,2+grid.u*grid.v*2);
    assert.equal(s.generated,1);assert.equal(s.draws,0);
    const samples=await p.ev(`(()=>{
      const {hdr}=capture,image=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.length/2);
      const rows=[];
      for(let y=106;y<255;y+=4)for(let x=244;x<396;x+=2){
        const p=(y*640+x)*4;rows.push([x,y,...image.slice(p,p+3)]);
      }
      return rows;
    })()`);
    const largest=[0,0,0],total=[0,0,0],tau=2*Math.PI;
    for(const [x,y,u,v,b] of samples){
      const X=(x+.5-320)/360,Y=(180-y-.5)/360;
      let lo=0,hi=1;
      // Unfold the mirror. Solve the parametric cosine surface directly,
      // independently of grid resolution, UV interpolation and GPU normals.
      for(let j=0;j<42;j++){
        const m=(lo+hi)/2;
        if(1.5-3*m>X*(5.996+.48*Math.cos(tau*m)))lo=m;else hi=m;
      }
      const d=.48*tau*Math.sin(tau*lo);
      const ref=[lo,.5+Y*(5.996+.48*Math.cos(tau*lo))/3,.5+.4*d/Math.hypot(3,d)];
      [u,v,b].forEach((r,i)=>{
        const delta=Math.abs(r-ref[i]);
        largest[i]=Math.max(largest[i],delta);total[i]+=delta;
      });
    }
    const mean=total.map(x=>x/samples.length);
    t.diagnostic(JSON.stringify({grid,samples:samples.length,largest,mean,s,first}));
    assert.ok(largest.every(x=>x<.0015)&&mean.every(x=>x<.00035),JSON.stringify({largest,mean}));
    await press(p,'KeyD');const direct=await get(p);
    const next=await p.ev('wl.renderer.patches');
    assert.ok(next.draws>0);assert.equal(next.generated,1);assert.equal(next.rayReadbacks,1);
    assert.notEqual(first.hdr,direct.hdr);
    await press(p,'KeyD');const again=await get(p);
    for(const k of ['hdr','rgba','faces'])assert.equal(again[k],first[k]);
    await p.ev('wl.renderer.device.destroy()');
    assert.ok(await p.until('wl.recovered===1',15000));
    await p.settle();
    const restored=await p.ev('('+frame+')(0,640,1)');
    for(const k of ['hdr','rgba','faces','state'])assert.equal(restored[k],again[k]);
    assert.deepEqual(await p.ev('[wl.lost,wl.recovered,wl.trap,wl.renderer.patches.rayReadbacks]'),[1,1,null,1]);
  }));
});

test('07.03 a formula glass sheet transmits both optional mesh levels, radiance and updated tint',async t=>{
  const pane='patch Pane(u,v){return vec3(5.0-10.0*u,6.0*v-3.0,3.0)}';
  const mesh=`mesh Pane{
    let n=vec3(0.0,0.0,-1.0)
    vert_full(vec3(5.0,-3.0,3.0),n,vec2(0.0))
    vert_full(vec3(-5.0,-3.0,3.0),n,vec2(1.0,0.0))
    vert_full(vec3(5.0,3.0,3.0),n,vec2(0.0,1.0))
    vert_full(vec3(-5.0,3.0,3.0),n,vec2(1.0))
    tri(0,1,2)
    tri(2,1,3)
  }`;
  const make=decl=>webPage(resident(s=>s.replace('rayTriangles:4096','rayTriangles:4096,reflectionLayers:2')
    .replace('world {',decl+`
    material Glass medium {
      surface(f){return Medium{normal:f.normal,ior:1.4,rough:0.0,thickness:0.06,absorption:vec3(0.3,1.0,0.7)}}
    }
    state pane:bool=true
    on key "KeyG" down {pane=!pane}
    world {`).replace('  if showA {','  if pane {draw Pane with Glass at Transform{}}\n  if showA {')));
  await openPages(640,{formula:make(pane),manual:make(mesh)},open=>open('formula',a=>open('manual',async b=>{
    const rows=[];
    for(const key of [null,'Digit2','Digit1','KeyC','KeyG','KeyG','Digit2','KeyR']){
      if(key)for(const p of [a,b])await press(p,key);
      const x=await get(a),r=await get(b);
      for(const k of ['state','faces','hdr','rgba'])assert.equal(x[k],r[k],k);
      rows.push({key,faces:x.faces,hdr:x.hdr,rgba:x.rgba});
    }
    assert.deepEqual(rows.map(x=>x.faces),[2500,3436,2656,2656,2654,2656,1720,2500]);
    for(const k of ['hdr','rgba']){
      assert.equal(rows[0][k],rows.at(-1)[k]);assert.equal(rows[3][k],rows[5][k]);
      assert.notEqual(rows[3][k],rows[4][k]);assert.equal(new Set(rows.map(x=>x[k])).size,6);
    }
    assert.equal(await a.ev('wl.renderer.patches.rayReadbacks'),1);
    t.diagnostic(JSON.stringify({glass:rows}));
  })));
});
