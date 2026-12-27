// A foreground sprite and its mirror image are distinct contributions.
// Verify both in linear light before tone mapping, including their overlap.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const full=[0,0,320,180],channels=320*180*3;
const hash=frame=>createHash('sha256').update(frame.rgba).digest('hex');
const scene=(cloud,mode,eye=2,fov=.927295218,near=.1)=>`use s from "std/stock"
program "Cloud across a mirror" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayCloud:true,rayTriangles:4,curve:"linear",oit:${mode==='oit'}}
cloud {count:1,emitter:"point",color:[0.75,0.375,0.125,0.75],additive:${mode==='additive'},${cloud}}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
material Back {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.0625,0.03125,0.015625),unlit:true}}
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,${eye.toFixed(6)}),look:vec3(0.0,0.0,-1.0),near:${near},fov:${fov}}
  draw s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0))
  draw s.Panel with Back at transform(vec3(0.0,0.0,4.504),yaw(180deg),vec3(12.0,7.0,1.0))
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
}`;
const tint=[.75,.375,.125],back=[1/16,1/32,1/64];
function over(bg,alpha,additive=false,lighting=1){
  return bg.map((c,i)=>c*(additive?1:1-alpha)+tint[i]*lighting*alpha);
}
function disc(dx,dy,radius){
  const u=Math.max(0,Math.min(1,(1-Math.hypot(dx,dy)/radius)/.8));
  return .75*u*u*(3-2*u);
}

// Focus is 180 px. The real camera at +2 sees the point 1 unit away,
// the virtual camera at -1.996 sees it 2.996 units away. There is only
// one contributor on each side, so weighted OIT reduces to alpha over.
for(const mode of ['alpha','additive','oit']){
  test('07.03 '+mode+' cloud in front of a mirror retains both images',async t=>{
    const run=await harness(t);
    const source=scene('origin:[0.5,0,1],radius:36',mode);
    await run({source},async p=>{
      const expected=(x,y)=>{
        const alpha=depth=>disc(x+.5-(160+90/depth),y+.5-90,36);
        const mirror=over(back,alpha(2.996),mode==='additive');
        return over(mirror,alpha(1),mode==='additive');
      };
      // A perfect metal receives no diffuse GI. The two extra passes
      // change the target used by the overlay but must preserve its image.
      let baseline;
      for(const [step,gi] of [0,.3,0].entries()){
        if(step)await p.ev('wl.world.cinema.set({gi:'+gi+'})');
        const f=await linearFrame(p,full);
        const passes=await p.ev('wl.world.cinema.stats.passes');
        const digest=hash(f);
        checkLinear(t,f,expected,{front:mode,step,gi,passes,hash:digest},channels);
        baseline??={digest,passes};
        assert.equal(passes,baseline.passes+(gi?2:0));
        assert.equal(digest,baseline.digest);
      }
    });
  });
}

// The first sample after reset moves the image by -1/6 px in Y. A
// jittered ray direction used as a depth axis swaps these LOD decisions:
// the lower point at 6 disappears and the upper one at 6.0003 returns.
test('07.03 first TAA sample after reset preserves reflected cloud LOD',async t=>{
  const run=await harness(t);
  const source=scene('positions:"xyz",radius:24,lodNear:6.0001,lodFar:6.0002,lodDensity:0','alpha')
    .replace('count:1','count:2').replace('curve:"linear"','curve:"linear",taa:0.5')
    .replace('material Mirror',`storage xyz:[vec4;2]
compute position(i) start -> xyz {
  return if i==0 {vec4(0.0,-1.5,4.004,1.0)} else {vec4(0.0,1.5,4.0043,1.0)}
}
material Mirror`);
  await run({source},async p=>{
    await p.pixels();
    await p.ev('wl.world.cinema.reset()');
    const rgba=await p.pixels();
    const {age,jitter,hdr}=await p.ev(`(async()=>{
      const {w,h,image,age,jitter}=(await wl.world.cinema.snapshot()).temporal;
      if(w!==320||h!==180)throw Error('unexpected history dimensions');
      const pixels=new Float16Array(image.buffer,image.byteOffset,w*h*4);
      const hdr=[];
      for(let i=0;i<pixels.length;i+=4)hdr.push(pixels[i],pixels[i+1],pixels[i+2]);
      return {age,jitter,hdr};
    })()`);
    assert.equal(age,1);
    assert.ok(jitter[0]===0&&Math.abs(jitter[1]+1/6)<1e-9);
    const f={rgba,hdr,rect:full};
    checkLinear(t,f,(x,y)=>over(back,disc(x+.5-160,y+.5-135+1/6,24)),
      {taa:.5,age,jitter,hash:hash(f)},channels);
  });
});

// The two scenes produce the same projected triangle. In the small scene
// its world-space cross product has magnitude 3.6e-11, even though the
// image spans more than fifty pixels. No pixel centre lies on the edges.
for(const scale of [1,.001]){
  test('07.03 reflected mesh keeps its projected area at world scale '+scale,async t=>{
    const run=await harness(t);
    const cloud='origin:[0,0,'+(1.1*scale)+'],scale:'+(scale*.01)+',mesh:[-0.3,-0.3,0,0.3,-0.3,0,0,0.3,0]';
    const source=scene(cloud,'alpha',scale,.01,scale*.1);
    await run({source},async p=>{
      const f=await linearFrame(p,full);
      const half=.003*90/(2.098*Math.tan(.005));
      const lit=over(back,.75,false,.25+.75/Math.sqrt(5));
      checkLinear(t,f,(x,y)=>{
        const u=Math.abs(x+.5-160),v=y+.5-90;
        return v<=half&&2*u<=v+half?lit:back;
      },{scale,hash:hash(f)},channels);
    });
  });
}
