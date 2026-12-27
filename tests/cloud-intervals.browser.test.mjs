// Additional integration coverage for intervals, transmission, OIT and
// external history. This uses only native WL declarations on the render path.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const full=[0,0,320,180];
const hash=b=>createHash('sha256').update(b).digest('hex');
const scene=(opts,cloud,defs='',draw='')=>`use s from "std/stock"
program "Reflected intervals" {tick_rate:60hz}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayCloud:true,curve:"linear"${opts}}
cloud {${cloud}}
${defs}
material Mirror {
  surface(f){return Surface{normal:f.normal,metal:1.0,albedo:vec3(1.0),rough:0.04}}
}
world {place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.0,1.0))}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  ${draw}
}`;
const pass=`material Glass medium {
  surface(f){return Medium{normal:f.normal,ior:1.0,absorption:vec3(0.125,0.5,1.0),rough:0.0,thickness:1.0}}
}`;
const pane='draw s.Panel with Glass at transform(vec3(0.0,0.0,4.004),yaw(180deg),vec3(12.0,7.0,1.0))';
const centres=`storage xyz:[vec4;3]
storage shades:[vec4;3]
compute position(i) start -> xyz {
  let depth=5.0+f32(i)*1.5
  return vec4((f32(i)-1.0)*depth/3.0,0.0,depth-1.996,1.0)
}
compute shade(i) start -> shades {
  return if i==0 {vec4(0.5,0.0,0.0,1.0)} else {
    if i==1 {vec4(0.0,0.5,0.0,1.0)} else {vec4(0.0,0.0,0.5,1.0)}
  }
}`;
function disc(dx,dy,r){
  const u=Math.max(0,Math.min(1,(Math.hypot(dx,dy)/r-.2)/.8));
  return 1-u*u*(3-2*u);
}

// Independently unfold both microfacets. Each lane has its own virtual
// camera and path length through the filter. Uniformity is in solid angle.
function roughDisc(x,y){
  if(y<62||y>=118||x<70||x>=250)return [0,0,0];
  const unit=v=>{const n=Math.hypot(...v);return v.map(q=>q/n);};
  const u=(x-159.5)/180,v=(89.5-y)/180;
  // The mirror's 0.04 roughness is stored in RGBA16F (exponent -5).
  const incident=unit([u,v,-1]),alpha=(Math.round(.04*32768)/32768)**2;
  const [a,b,c]=unit([-alpha*u,-alpha*v,1]);
  let bits=x*1973+y*9277+1013;
  bits=Math.imul(bits^(bits>>>16),0x85ebca77);
  bits=Math.imul(bits^(bits>>>13),0xc2b2ae3d);
  const rgb=[0,0,0];
  for(let lane=0;lane<2;lane++){
    const theta=Math.acos(1-(1+c)*(lane+.5)/2);
    const angle=2*Math.PI*((bits>>>12)/2**20+lane*(Math.sqrt(5)-1)/2);
    const n=unit([alpha*(a+Math.sin(theta)*Math.cos(angle)),
      alpha*(b+Math.sin(theta)*Math.sin(angle)),c+Math.cos(theta)]);
    function reflect(vec){
      const projection=vec.reduce((s,q,i)=>s+q*n[i],0);
      return vec.map((q,i)=>q-2*projection*n[i]);
    }
    const out=reflect(incident);
    const lambda=z=>(Math.hypot(1,alpha*Math.tan(Math.acos(z)))-1)/2;
    const weight=(1+lambda(-incident[2]))/(1+lambda(-incident[2])+lambda(out[2]));
    for(let i=0;i<3;i++){
      const depth=5+1.5*i;
      const [X,Y,Z]=reflect([(i-1)*depth/3-2*u,-2*v,depth-2]);
      const dx=180*((X+2*u)/(2-Z)-u);
      const dy=180*((Y+2*v)/(2-Z)-v);
      rgb[i]+=.25*weight*disc(dx,dy,25)*Math.exp(-[0,.25,1][i]/out[2]);
    }
  }
  return rgb;
}

test('07.03 a ray cloud receives only the traversed part of a coloured slab',async t=>{
  const run=await harness(t);
  for(const path of ['',',reflectionBounces:2',',reflectionBounces:2,reflectionBranches:2',',rayRoughSamples:2']){
    const source=scene(',rayMedia:true,reflectionLayers:2'+path,
      'count:3,positions:"xyz",colors:"shades",radius:25',centres+'\n'+pass,pane);
    await run({source},async p=>{
      const f=await linearFrame(p,full);
      checkLinear(t,f,path.includes('rayRoughSamples')?roughDisc:(x,y)=>{
        const u=x-159.5,v=y-89.5;
        const slope=Math.hypot(1,u/180,v/180);
        return [0,.25,1].map((loss,i)=>.5*Math.exp(-loss*slope)*disc(u-(i-1)*60,v,25));
      },{path,hash:hash(f.rgba)},172800);
    });
  }
});

test('07.03 weighted transparency retains distance and extinction for overlapping points',async t=>{
  const run=await harness(t);
  const source=scene(',oit:true','count:2,positions:"xyz",colors:"tint",radius:28,additive:false',`
storage xyz:[vec4;2]
storage tint:[vec4;2]
compute position(i) start -> xyz {return vec4(0.0,0.0,3.004+3.0*f32(i),1.0)}
compute tone(i) start -> tint {return if i==0 {vec4(0.5,0.0,0.0,0.7)} else {vec4(0.0,0.5,0.0,0.5)}}`);
  await run({source},async p=>{
    const f=await linearFrame(p,full);
    checkLinear(t,f,(x,y)=>{
      const a=disc(x-159.5,y-89.5,28);
      const w=(alpha,z)=>alpha*(.05+alpha*alpha)/(1+.03*z*z);
      const red=w(.7*a,5),green=w(.5*a,8);
      const gain=.5*(1-(1-.7*a)*(1-.5*a))/Math.max(1e-7,red+green);
      return [gain*red,gain*green,0];
    },{oit:true,hash:hash(f.rgba)},172800);
  });
});

test('07.03 GPU trail history and reflected LOD survive a world snapshot and replay',async t=>{
  const run=await harness(t);
  const source=scene('','count:9,positions:"xyz",segments:4,trail:0.19,radius:5,color:[0.6,0.4,0.2,0.8],lodNear:10,lodFar:12,lodDensity:0',`
storage xyz:[vec4;9]
compute stepPoints(i,step,_dt) tick -> xyz {
  let x=(f32(step)-12.0)*0.25
  return vec4(x,f32(i-4)*0.45,if i==8 {16.0} else {4.004},1.0)
}`);
  await run({source},async p=>{
    const take=async ticks=>{
      await p.ev('wl.step('+ticks+')');
      return linearFrame(p,full);
    };
    const a=await take(12);
    await p.ev('wl.world.snapshot().then(v=>{window.save=v})');
    const b=await take(5);
    assert.notEqual(hash(a.rgba),hash(b.rgba));
    await p.ev('wl.world.restore(window.save)');
    const copy=await linearFrame(p,full);
    assert.equal(hash(copy.rgba),hash(a.rgba));
    const replay=await take(5);
    assert.equal(hash(replay.rgba),hash(b.rgba));
    const at=(x,y)=>a.hdr[3*(y*320+x)];
    // Slot 4 crosses the centre at step 11. A head-only renderer leaves
    // x=115 black. Far slot 8 projects to row 72, between two live rows.
    assert.ok(at(115,89)>.03);
    assert.equal(at(156,72),0);
    t.diagnostic(JSON.stringify({trail:true,saved:hash(a.rgba),advanced:hash(b.rgba),tail:at(115,89)}));
  });
});

test('07.03 a closed volume restores the lens and retains the correct cloud loss on both sides',async t=>{
  const run=await harness(t);
  const glass=pass.replace('Glass medium','Glass medium two_sided').replace('thickness:1.0','boundary:true');
  const box='mesh Tank {crease(45deg);form.box(vec3(0.0),vec3(7.0,4.0,0.5),NO_ROTATION)}';
  const model=centres+'\n'+glass+'\n'+box;
  for(const path of ['',',reflectionBounces:2,reflectionBranches:2']){
    const source=scene(',rayMedia:true,reflectionLayers:2,rayMediumDepth:1'+path,
      'count:3,positions:"xyz",colors:"shades",radius:25',model,
      'draw Tank with Glass at transform(vec3(0.0,0.0,4.504),NO_ROTATION,vec3(1.0))')
      .replace('program "', 'use form from "std/form"\nprogram "');
    await run({source},async p=>{
      const f=await linearFrame(p,full);
      checkLinear(t,f,(x,y)=>{
        const u=x-159.5,v=y-89.5,slope=Math.hypot(1,u/180,v/180);
        return [0,.25,1].map((loss,i)=>.5*Math.exp(-loss*slope)*disc(u-(i-1)*60,v,25));
      },{closed:true,path,hash:hash(f.rgba)},172800);
    });
  }
});

test('07.03 reflected cloud reaches the last of 1,048,576 GPU slots without a CPU readback',async t=>{
  const run=await harness(t);
  // Every point stays alive. The first 1,048,575 lie beyond the horizontal
  // reflection cone, ordered by X. Only the last should reach this mirror.
  const source=scene('','count:1048576,positions:"xyz",radius:16,color:[0.6,0.3,0.2,0.75]',`
storage xyz:[vec4;1048576]
compute seedPoint(i) start -> xyz {
  let x=if i==1048575 {0.0} else {40.0+f32(i)*0.0001}
  return vec4(x,0.0,4.004,1.0)
}`);
  await run({source},async p=>{
    const f=await linearFrame(p,full);
    const info=await p.ev('({count:wl.world.cinema.stats.rayCloudPrimitives,drawn:wl.world.cloud.stats.drawn,tree:wl.world.cinema.stats.rayCloudBytes,downloaded:wl.world.compute.stats.downloaded})');
    assert.deepEqual(info,{count:1048576,drawn:1048576,tree:41943040,downloaded:0});
    checkLinear(t,f,(x,y)=>[.6,.3,.2].map(c=>c*.75*disc(x-159.5,y-89.5,16)),{info,hash:hash(f.rgba)},172800);
  });
});

test('07.03 a trail uses head depth even when the tail projects through the backing or behind the mirror',async t=>{
  const run=await harness(t);
  for(const [origin,velocity,wall] of [[[4,0,14.004],[-120,0,-660],4.004],[[.4,0,-1.496],[36,0,270],4.004],[[4,0,14.004],[-120,0,-660],2.504]]){
    const source=scene('',`count:1,emitter:"point",origin:[${origin}],velocity:[${velocity}],radius:2,trail:1000,additive:false`,
      'material Back {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true}}}',
      `draw s.Panel with Back at transform(vec3(0.0,0.0,${wall}),yaw(180deg),vec3(12.0,7.0,1.0))`);
    await run({source},async p=>{
      await p.ev('wl.step(1)');
      const f=await linearFrame(p,full);
      const pos=origin.map((v,i)=>v+velocity[i]/60);
      const tail=pos.map((v,i)=>v+(origin[i]-v)*Math.exp(-1/60000));
      const project=v=>159.5+180*v[0]/(1.996+v[2]);
      const start=project(pos),end=project(tail);
      checkLinear(t,f,(x,y)=>{
        const u=Math.min(1,Math.max(0,(x-start)/(end-start)));
        const a=pos[2]>=wall?0:disc(x-start-u*(end-start),y-89.5,2)*(1-.94*u);
        return [a,a,a];
      },{streak:origin[2],wall,hash:hash(f.rgba)},172800);
    });
  }
});
