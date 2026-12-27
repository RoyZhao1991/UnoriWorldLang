import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// A small pane intersects only the light-to-target ray. Its nearest edge
// stays to the right of the entire probe region as seen in the mirror.
const base=readFileSync(new URL('../acceptance/07/lighting-reflection.wl',import.meta.url),'utf8');
const scene=base.replace('cinema {','cinema {rayMedia:true,reflectionLayers:2,')
  .replace('material Sheet {',`input loss:vec3=vec3(0.12,1.3,3.2)
input depth:f32=0.27
input ior:f32=1.5
input opaque:bool=false
uniform index:f32=1.5
material Filter medium two_sided {
  surface(f){
    let thickness=if f.pixelSpan>0.0 {f.tint.w} else {0.0}
    return Medium{normal:f.normal,ior:index,absorption:f.tint.xyz,rough:0.0,thickness:thickness}
  }
}
material Sheet {`)
  .replace('  if block {','  index=ior\n  if block {')
  .replace(/    draw s.Block[^\n]+/,`    draw s.Panel with Filter at transform(vec3(0.5,0.0,4.5),NO_ROTATION,vec3(0.62,0.62,1.0)) tint vec4(loss,depth)
    if opaque{
      draw s.Panel with s.Lamp at transform(vec3(0.75,0.0,4.25),NO_ROTATION,vec3(0.5,0.5,1.0)) radiance vec3(0.0)
    }`);
const area=[156,86,164,94];
const count=192;
const defaults={block:true,opaque:false,ior:1.5,depth:.27,loss:[.12,1.3,3.2]};
const settings=[{}, {ior:1,loss:[0,0,0]}, {ior:1.9,depth:.41,loss:[3,.02,1]}, {opaque:true}];
function ratio(x,y,mode,params){
  const {opaque,ior,depth,loss}=params;
  if(opaque)return [0,0,0];
  const px=(x-159.5)*6.996/180,py=(89.5-y)*6.996/180;
  const distance=Math.hypot(1-px,py,1);
  const c=mode==='sun'?Math.SQRT1_2:1/distance;
  const t=Math.sqrt(1-(1-c*c)/(ior*ior));
  const s=(c-ior*t)/(c+ior*t),p=(t-ior*c)/(t+ior*c);
  const through=1-.5*(s*s+p*p);
  const cap=mode==='sun'?Infinity:distance/2;
  const d=depth===0?cap:Math.min(cap,depth/t);
  return loss.map(k=>through*Math.exp(-k*d));
}
test('07.03 sunlight, local lamps, spotlights and array lights cast RGB transmission on a surface beyond the mirror',async t=>{
  const run=await harness(t);
  for(const array of [false,true]){
    const source=array?scene.replace('cinema {','cinema {contact:1.0,lights:"lamps",lightCount:"used",')
      .replace('input loss:',`state used:i32=1
state lamps:[vec4;2]=[vec4(1.0,0.0,4.0,3.0),vec4(2.1,2.2,2.3,0.0)]
input loss:`):scene;
    await run({source},async p=>{
      for(const mode of array?['array']:['sun','point','spot']){
        const frame=async patch=>{
          const opts={...defaults,...patch,intensity:array||mode==='sun'?0:1,sunlight:mode==='sun' ? .5 : 0,cone:mode==='spot'};
          await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
          return linearFrame(p,area);
        };
        const open=await frame({block:false});
        assert.ok(Math.min(...open.hdr)>.002);
        for(const patch of mode==='sun'?settings:[...settings,{depth:0},{depth:3}]){
          const params={...defaults,...patch};
          const test=await frame(patch);
          checkLinear(t,test,(x,y)=>{
            const k=((y-area[1])*8+x-area[0])*3;
            return ratio(x,y,mode,params).map((r,j)=>open.hdr[k+j]*r);
          },{mode,patch,firstRGB:test.hdr.slice(0,3)},count);
        }
        assert.deepEqual(await frame({block:false}),open);
      }
    });
  }
});
