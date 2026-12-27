import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';

const url=new URL('../acceptance/07/mirror-layers.wl',import.meta.url);
const source=readFileSync(url,'utf8');
import {linear,linearFrame,checkLinear} from './ray-linear.mjs';
const rect=[113,54,207,126];
const front=[.03,.04,.07],background=[.08,.16,.56];
const over=(a,b,w)=>a.map((x,k)=>x*(1-w)+b[k]*w);
const orange=[.95,.19,.055],cyan=[.02,.89,.75];
const defaults={orange:.65,cyan:.45,reverse:false,swap:false,slide:0,hide:false};
async function frame(p,patch){
  await p.ev('wl.io.write('+JSON.stringify({...defaults,...patch})+');wl.step(1)');
  return linearFrame(p,rect);
}
// Independent virtual camera behind the front plane. UV origin is top left.
// Compose in reverse depth order and linear light, without the GPU BVH.
function check(t,image,patch,cap=2,twoSided=false){
  const v={...defaults,...patch};
  const planes=[{rgb:orange,z:v.swap?4:3,a:v.orange,dx:v.slide,back:v.reverse},
    {rgb:cyan,z:v.swap?3:4,a:v.cyan,dx:0}].filter(p=>!p.back||twoSided).sort((l,r)=>l.z-r.z);
  checkLinear(t,image,(x,y)=>{
    let result=v.hide||planes.length>cap?front:background;
    for(let j=Math.min(cap,planes.length)-1;j>=0;j--){
      const {a,dx,z,rgb,back}=planes[j];
      const wx=(x-159.5)*(z+1.996)/180,wy=(89.5-y)*(z+1.996)/180;
      const u=.5+(wx-dx)*(back?1:-1)/5,w=.5-wy/3.2;
      assert.ok(u>0&&u<1&&w>0&&w<1);
      const alpha=Math.max(0,Math.min(1,a*(.6+.4*Math.cos(2*Math.PI*(3*u+w)))));
      result=over(result,rgb,alpha);
    }
    return result;
  },{patch,cap,twoSided},20304,.011);
}
test('07.03 thin layers respect actual depth order, coverage, winding and backing in a WL mirror',async t=>{
  const run=await harness(t);
  await run(url,async p=>{
    const initial=await frame(p,{});
    check(t,initial,{});
    for(const patch of [{swap:true},{hide:true},{reverse:true},{orange:0,cyan:0},{orange:-1,cyan:2},{slide:.41,orange:.85},{slide:-.7,swap:true,hide:true}]){
      const rgba=await frame(p,patch);
      check(t,rgba,patch);
      assert.notDeepEqual(rgba,initial);
    }
    assert.deepEqual(initial,await frame(p,{}));
    // Conservative bounding spheres can reach the frustum. The primary
    // raster must still show only the mirror when reflections are disabled.
    await p.ev('wl.world.cinema.set({reflection:0})');
    const bare=await p.pixels();
    for(let y=54;y<126;y++)for(let x=113;x<207;x++)for(let k=0;k<3;k++)
      assert.ok(Math.abs(linear(bare[(320*y+x)*4+k])-front[k])<.005);
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});
test('07.03 one-layer cap truncates before a second sheet, admits an opaque backing and honors two-sided WL sheets',async t=>{
  const run=await harness(t);
  await run({source:source.replace('reflectionLayers:2','reflectionLayers:1')},async p=>{
    for(const patch of [{},{swap:true},{reverse:true}])check(t,await frame(p,patch),patch,1);
  });
  await run({source:source.replace('Film blend','Film blend two_sided')},async p=>{
    const patch={reverse:true};
    check(t,await frame(p,patch),patch,2,true);
  });
});
test('07.03 release uses the same layers with OIT and responds to WL keyboard inputs',async t=>{
  const run=await harness(t);
  await run({source:source.replace('reflectionLayers:2','oit:true,reflectionLayers:2')},async p=>{
    const shot=async()=>linearFrame(p,rect,png(await p.shot()).rgba);
    const key=async code=>{await p.key(code,true);await p.key(code,false);await new Promise(ok=>setTimeout(ok,130));};
    assert.ok(await p.ev('!wl.prog'));
    check(t,await shot(),{});
    await key('Space');check(t,await shot(),{swap:true});
    await key('KeyB');check(t,await shot(),{swap:true,hide:true});
  },true);
});

test('07.03 sixteen sheets transmit the backing, a seventeenth stops at the requested budget',async t=>{
  const run=await harness(t);
  const stack=source.replace('reflectionLayers:2','reflectionLayers:16').replace('rayTriangles:8','rayTriangles:38')
    .replace('f.tint.w*stripe','f.tint.w')
    .replace(/  draw s.Panel with Film[\s\S]*?  if !\(hide/, `  let n=if swap {17} else {16}
  for i in 0..n{
    let fi=f32(i)
    draw s.Panel with Film at transform(vec3(0.0,0.0,2.5+fi*0.125),back,vec3(5.0,3.2,1.0)) tint vec4(fi/16.0,0.55,0.18,0.0625)
  }
  if !(hide`);
  await run({source:stack},async p=>{
    for(const swap of [false,true]){
      let v=swap?front:background;
      for(let i=15;i>=0;i--)v=over(v,[i/16,.55,.18],1/16);
      checkLinear(t,await frame(p,{swap}),()=>v,{count:swap?17:16},20304);
    }
  });
});

test('07.03 thin sheets attenuate secondary spot and sun visibility, opaque blockers stop light',async t=>{
  const run=await harness(t);
  const lit=readFileSync(new URL('../acceptance/07/lighting-reflection.wl',import.meta.url),'utf8')
    .replace('cinema {','cinema {reflectionLayers:2,')
    .replace('material Sheet {',`material Filter blend two_sided {
      surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),opacity:0.4,unlit:true}}
    }
    material Sheet {`);
  for(const blend of [false,true]){
    await run({source:blend?lit.replace('with s.Lamp','with Filter'):lit},async p=>{
      const red=async (block,sun)=>{
        await p.ev('wl.io.write('+JSON.stringify({cone:true,block,sunlight:sun ? .5 : 0,intensity:sun?0:1})+');wl.step(1)');
        return linear((await p.pixels())[(90*320+160)*4]);
      };
      for(const sun of [false,true]){
        const clear=await red(false,sun),filtered=await red(true,sun);
        // A two-sided closed box crosses the light ray twice.
        t.diagnostic(JSON.stringify({blend,sun,clear,filtered}));
        assert.ok(clear>.05);
        assert.ok(Math.abs(filtered-(blend?clear*.6*.6:0))<.005);
      }
    });
  }
});

test('07.03 indexed curved surfaces move and return exactly when absolute endpoints reuse the BVH',async t=>{
  const run=await harness(t);
  const curve=readFileSync(new URL('../acceptance/07/moving-mesh.wl',import.meta.url),'utf8')
    .replace('cinema {','cinema {reflectionBounces:2,');
  await run({source:curve},async p=>{
    const frames=[];
    const read=()=>p.ev('wl.world.cinema.stats');
    const before=await read();
    for(const phase of [0,.075,.15,.075,0]){
      await p.ev('wl.io.write({animate:false,phase:'+phase+'});wl.step(1)');
      frames.push(await p.pixels());
    }
    const after=await read();
    assert.equal(after.rayTriangles,2642);
    assert.ok(after.rayReuses-before.rayReuses>=4);
    assert.notDeepEqual(frames[0],frames[1]);
    assert.notDeepEqual(frames[1],frames[2]);
    assert.deepEqual(frames[0],frames[4]);
    assert.deepEqual(frames[1],frames[3]);
  });
});

test('07.03 an explicit radiance wins over visible screen colour, even without surface closures',async t=>{
  const run=await harness(t);
  const scene=`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,reflectionBounces:2,rayTriangles:8,curve:"linear"}
material Front {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0,rough:0.05}}}
material Red {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(1.0,0.0,0.0),unlit:true}}}
sky(_d){return vec3(0.0)}
world{
  place s.Panel with Front at transform(vec3(0.0),yaw(60deg),vec3(0.68,0.85,1.0)) radiance vec3(0.0)
  place s.Panel with Red at transform(vec3(0.866,0.0,-0.5),NO_ROTATION,vec3(0.82,1.5,1.0)) radiance vec3(0.0,0.8,0.0)
}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
  for(const auto of [false,true]){
    const source=auto?scene.replace('world{','world{place s.Panel with Red at transform(vec3(90.0,0.0,2.0),NO_ROTATION,vec3(1.0))'):scene;
    await run({source},async p=>{
      const frame=await linearFrame(p,[155,80,165,100]);
      assert.equal(frame.rgba[4*(90*320+222)],255,'unreflected emitter should be red');
      checkLinear(t,frame,()=>[0,.8,0],{auto},600);
    });
  }
});
