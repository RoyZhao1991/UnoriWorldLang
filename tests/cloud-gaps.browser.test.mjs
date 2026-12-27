// Compare the opt-in empty-space test to the ordinary tree and to an
// independent full-screen projection, without reading the particle buffers.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const full=[0,0,320,180],channels=320*180*3;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const red=[.75,.125,.25,.5],blue=[.125,.25,.75,.625];
function scene({count,body},gaps){
  return `use s from "std/stock"
program "Reflected point bounds" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayCloudGaps:${gaps},rayTriangles:4,curve:"linear"}
cloud {count:${count},positions:"xyz",radii:"sizes",colors:"tints",additive:false}
storage xyz:[vec4;${count}]
storage sizes:[f32;${count}]
storage tints:[vec4;${count}]
state wall:bool=false
on key "KeyB" down {wall=!wall}
${body}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
material Back {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.0625,0.03125,0.015625),unlit:true}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  if wall {draw s.Panel with Back at transform(vec3(0.0,0.0,4.504),yaw(180deg),vec3(12.0,7.0,1.0))}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
}

// Each tuple is a projected offset from the optical axis in pixels,
// positive Y up. Alpha is applied in source slot order, including the
// case where a farther blue point must cover a nearer red point.
function reference(points,wall=false){
  const rgb=new Float64Array(channels);
  if(wall)for(let i=0;i<channels;i+=3)rgb.set([1/16,1/32,1/64],i);
  for(const [dx,dy,r,color] of points){
    const cx=160+dx,cy=90-dy;
    for(let y=Math.max(0,Math.floor(cy-r));y<Math.min(180,cy+r);y++){
      for(let x=Math.max(0,Math.floor(cx-r));x<Math.min(320,cx+r);x++){
        const v=Math.max(0,Math.min(1,(1-Math.hypot(x+.5-cx,y+.5-cy)/r)/.8));
        const a=color[3]*v*v*(3-2*v),j=(y*320+x)*3;
        for(let k=0;k<3;k++)rgb[j+k]=rgb[j+k]*(1-a)+color[k]*a;
      }
    }
  }
  return (x,y)=>rgb.subarray(3*(320*y+x),3*(320*y+x+1));
}

async function drag(p,from,to){
  for(const [kind,x] of [['mousePressed',from],['mouseMoved',to],['mouseReleased',to]]){
    await p.mouse(kind,x,90,{button:'left',buttons:kind==='mouseReleased'?0:1});
    await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    await p.ev('wl.step(1)');
  }
}

// Same 64 separate discs. In the interleaved layout every eight-slot
// leaf reaches all four quadrants and contains a large central void.
function grid(interleaved){
  const dots=[];
  for(const a of [-1,1])for(const b of [-1,1])
    for(let i=0;i<4;i++)for(let j=0;j<4;j++)dots.push([a*(60+18*i),b*(24+16*j),6,red]);
  return {name:interleaved?'interleaved':'sparse',count:64,frames:[reference(dots)],body:`
compute placePoint(i) frame -> xyz {
  let k=${interleaved?'i':'(i%16)*4+i/16'}
  let x=if k%2==0 {1.0} else {-1.0}
  let y=if k%4<2 {1.0} else {-1.0}
  return vec4(x*(2.0+0.6*f32((k/4)%4)),y*(0.8+f32(k/16)*16.0/30.0),4.004,1.0)
}
compute width(_i) frame -> sizes {return 6.0}
compute color(_i) frame -> tints {return vec4(0.75,0.125,0.25,0.5)}`};
}

const colors=`compute color(i) frame -> tints {
  return if i==0 {vec4(0.75,0.125,0.25,0.5)} else {vec4(0.125,0.25,0.75,0.625)}
}`;
const radii={name:'radius',count:2,body:`
state size:f32=42.75
storage width:[f32;1] from size
on key "Space" down {size=128.25}
compute placePoint(i) frame -> xyz {return vec4((2.0*f32(i)-1.0)*11.0/3.0,0.0,4.004,1.0)}
compute radius(_i) frame -> sizes {return width[0]}
${colors}`,key:'Space',
  frames:[42.75,128.25].map(r=>reference([[-110,0,r,red],[110,0,r,blue]]))};

// The midpoint is empty but both Z faces are occupied. The backing
// shortens only the far end of the interval and hides the far point.
const axial={name:'axis',count:2,body:`
compute placePoint(i) frame -> xyz {return vec4(0.0,0.0,3.004+12.0*f32(i),1.0)}
compute radius(i) frame -> sizes {return 31.0-13.0*f32(i)}
${colors}`,key:'KeyB',
  frames:[reference([[0,0,31,red],[0,0,18,blue]]),reference([[0,0,31,red]],true)]};

// 10 leaves padded to 16. Dragging moves two different-depth slots out
// of their shared right-hand stack into the old gap and revives leaf 4.
// The final blue slot sits alone, beside wholly empty subtrees.
const moving={name:'drag',count:73,body:`
state held:bool=false
state moved:f32=0.0
storage shift:[f32;1] from moved
on pointer down(_p,_b){held=true}
on pointer move(_p,d){if held {moved=if d.x>0.0 {1.0} else {0.0}}}
on pointer up(_p,_b){held=false}
compute placePoint(i) frame -> xyz {
  if i<2 {return vec4((2.0*f32(i)-1.0)*4.0,1.6,4.004,1.0)}
  if i==32 {return vec4(0.0,-1.6,4.004,1.0)}
  let depth=if i==72 {8.0} else {5.0}
  return vec4((1.0-shift[0])*depth*96.0/180.0,0.0,depth-1.996,1.0)
}
compute radius(i) frame -> sizes {
  if i<2 {return 8.0}
  if i==32 {return 9.0*shift[0]}
  return if i==7 || i==72 {21.0} else {0.0}
}
compute color(i) frame -> tints {
  return if i==72 {vec4(0.125,0.25,0.75,0.625)} else {vec4(0.75,0.125,0.25,0.5)}
}`,
  frames:[96,0,96].map(x=>reference([[-120,48,8,red],[120,48,8,red],[x,0,21,red],
    ...(x===0?[[0,-48,9,red]]:[]),[x,0,21,blue]]))};

async function compare(t,run,fixture){
  const {name,count,frames,key}=fixture;
  const off=[];
  for(const gaps of [false,true]){
    await run({source:scene(fixture,gaps)},async p=>{
      assert.equal(await p.ev('wl.prog.meta.cinema.rayCloudGaps'),gaps);
      let previous=await p.ev('wl.world.cinema.stats.rayCloudBuilds??0');
      for(const [step,expected] of frames.entries()){
        if(step&&key){
          await p.key(key,true);await p.key(key,false);await p.ev('wl.step(1)');
        }else if(step){
          await drag(p,step===1?112:208,step===1?208:112);
          assert.deepEqual(await p.ev('[wl.state("main.moved"),!!wl.state("main.held")]'),[step%2,false]);
        }
        const f=await linearFrame(p,full);
        const [builds,n,downloaded]=await p.ev(`[wl.world.cinema.stats.rayCloudBuilds,
          wl.world.cinema.stats.rayCloudPrimitives,wl.world.compute.stats.downloaded]`);
        assert.ok(builds>previous);
        previous=builds;
        assert.deepEqual([n,downloaded],[count,0]);
        const hashes={hdr:digest(new Float32Array(f.hdr)),rgba:digest(f.rgba)};
        if(!gaps){off.push({f,hashes});continue;}
        const control=off[step];
        assert.deepEqual(hashes,control.hashes,name+' frame '+step);
        assert.deepEqual(f.hdr,control.f.hdr);
        assert.deepEqual(f.rgba,control.f.rgba);
        checkLinear(t,f,expected,{gaps:name,step,count,builds,downloaded,off:control.hashes,on:hashes},channels);
      }
    });
  }
  if(frames.length>1)assert.notEqual(off[0].hashes.rgba,off[1].hashes.rgba);
  if(frames.length===3)assert.deepEqual(off[0].hashes,off[2].hashes);
  return off[0].hashes;
}

test('07.03 cloud gap bounds preserve sparse and interleaved leaves',async t=>{
  const run=await harness(t);
  const sparse=await compare(t,run,grid(false));
  assert.deepEqual(await compare(t,run,grid(true)),sparse);
});
for(const fixture of [radii,axial,moving]){
  test('07.03 cloud gap bounds preserve '+fixture.name+' samples',async t=>{
    await compare(t,await harness(t),fixture);
  });
}
