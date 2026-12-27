import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-cloud.wl',import.meta.url);
const source=readFileSync(file,'utf8');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const full=[0,0,320,180],channels=320*180*3;
const key=async(p,code)=>{await p.key(code,true);await p.key(code,false);};
async function tap(p,code){
  await key(p,code);
  await p.ev('wl.step(1)');
}

// The reflected rays start 0.004 units above the mirror and diverge at
// 1/180 per viewport pixel. Compute centre and size independently of the
// GPU buffers. In particular the last slot is *behind* the central slot
// and must composite last, exactly as in the unsorted primary draw.
function reference({additive=false,move=0,swap=false,wide=false,back=false}){
  const image=new Float64Array(channels);
  if(back)for(let i=0;i<channels;i+=3)image.set([1/16,1/32,1/64],i);
  for(let i=1;i<=256;i++){
    if(i===255)continue; // fully transparent
    const z=i===256?6.004:3.004+i%3;
    if(back&&z>4.504)continue;
    const u=i%17,v=Math.floor(i/17),dx=.25*move*180/(1.996+z);
    const x0=i===256?160-dx:40+15*u+dx,y0=i===256?90:160-10*v;
    const r=(i===127?19:i===256?13:3+i%3)+(wide?(i===256?6:2):0);
    const rgb=i===256?[.8125,.1875,.03125]:i===127?[.0625,.4375,.875]:[.0625+u/32,.375,.625-v/32];
    if(swap)rgb.unshift(rgb.pop());
    for(let y=Math.floor(y0-r);y<y0+r;y++)for(let x=Math.floor(x0-r);x<x0+r;x++){
      const d=Math.hypot(x+.5-x0,y+.5-y0)/r;
      if(d>=1||x<0||x>=320||y<0||y>=180)continue;
      const t=Math.min(1,(1-d)/.8);
      const alpha=(i===256 ? .625 : .5)*t*t*(3-2*t);
      for(let k=0;k<3;k++){
        const j=(y*320+x)*3+k;
        image[j]=rgb[k]*alpha+image[j]*(additive?1:1-alpha);
      }
    }
  }
  return (x,y)=>image.subarray((y*320+x)*3,(y*320+x)*3+3);
}

function compare(t,a,b,details,mask){
  let max=0,sum=0,codes=0,signal=0,n=0;
  for(let i=0;i<320*180;i++){
    if(mask?.[i])continue;
    const j=i+319-2*(i%320);
    for(let c=0;c<3;c++){
      const d=Math.abs(a.hdr[3*i+c]-b.hdr[3*j+c]);
      const e=Math.abs(a.rgba[4*i+c]-b.rgba[4*j+c]);
      sum+=d;max=Math.max(max,d);codes=Math.max(codes,e);
      if(a.hdr[3*i+c]>.08)signal++;
      n++;
    }
  }
  const metrics={...details,n,signal,max,mean:sum/n,codes};
  t.diagnostic(JSON.stringify(metrics));
  assert.ok(n>140000&&signal>1000&&max<.04&&sum/n<.0015&&codes<=5,JSON.stringify(metrics));
}

test('07.03 mirrored cloud follows the GPU colour, position and radius streams in slot order',async t=>{
  const run=await harness(t),modes=[];
  for(const additive of [false,true]){
    await run(additive?{source:source.replace('additive:false','additive:true')}:file,async p=>{
      const hashes=new Set();
      async function sample(config,direct=false){
        const frame=await linearFrame(p,full);
        const hash=digest(frame.rgba);
        const details={additive,...config,hash,hdr:digest(new Float32Array(frame.hdr))};
        checkLinear(t,frame,reference({additive,...config}),details,channels);
        if(direct){
          await tap(p,'KeyD');
          compare(t,frame,await linearFrame(p,full),{unfolded:true,additive,...config});
          await tap(p,'KeyD');
          assert.equal(digest(await p.pixels()),hash);
        }
        hashes.add(hash);
        return hash;
      }
      const first=await sample({},true);
      modes.push(first);
      const state={};
      for(const [code,delta] of [['ArrowRight',{move:1}],['KeyC',{swap:true}],['Space',{wide:true}],['KeyB',{back:true}]]){
        await tap(p,code);
        await sample(Object.assign(state,delta),state.back);
      }
      await tap(p,'KeyR');
      assert.equal(await sample({}),first);
      assert.equal(hashes.size,5);
      const stats=await p.ev('({count:wl.world.cloud.stats.drawn,downloaded:wl.world.compute.stats.downloaded,dispatches:wl.world.compute.stats.dispatches})');
      assert.equal(stats.count,257);
      assert.equal(stats.downloaded,0);
      assert.ok(stats.dispatches>=30);
      t.diagnostic(JSON.stringify({additive,stats}));
    });
  }
  assert.notEqual(modes[0],modes[1]);
});

test('07.03 reflected selection includes the out-of-density slot only in its active generation',async t=>{
  const run=await harness(t);
  await run({source:source.replace('baseId:1001','baseId:1001,density:0.5')},async p=>{
    const center=[157,88,163,92];
    async function select(handle){
      await p.ev('wl.world.cloud.select('+handle+');wl.step(1)');
      return linearFrame(p,center);
    }
    const original=await select('null');
    const stale=await select('1257,1');
    const active=await select('1257,0');
    const reset=await select('null');
    assert.deepEqual(stale.hdr,original.hdr);
    assert.deepEqual(reset.hdr,original.hdr);
    assert.notEqual(digest(active.rgba),digest(original.rgba));
    // The selected particle's radius grows by 40%. The entire ROI stays
    // inside the fully covered portion of the disc.
    for(const [i,value] of active.hdr.entries())assert.ok(Math.abs(value-[3,1.3,.15][i%3])<.001);
    t.diagnostic(JSON.stringify({unselected:digest(original.rgba),selected:digest(active.rgba),n:active.hdr.length}));
  });
});

test('07.03 release builds reflect live cloud controls and restore the original frame',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev("location.protocol==='file:'&&!wl.step&&!wl.prog"));
    async function capture(code){
      if(code){
        const prev=await p.ev('wl.world.cinema.stats.frames');
        await key(p,code);
        assert.ok(await p.until('wl.world.cinema.stats.frames>'+prev+'+2',12000));
      }
      return digest(png(await p.shot()).rgba);
    }
    const initial=await capture();
    const hashes=[initial];
    for(const code of ['ArrowLeft','KeyC','Space','KeyB','KeyD'])hashes.push(await capture(code));
    assert.equal(new Set(hashes).size,hashes.length);
    assert.equal(await capture('KeyR'),initial);
    assert.ok(await p.ev("document.getElementById('trap').hidden"));
    t.diagnostic(JSON.stringify({release:true,hashes}));
  },true);
});

// The mesh oracle projects every triangle from the same WL grid. In the
// direct view hardware MSAA partially covers silhouette pixels. Only the
// direct comparison excludes a 0.6-pixel margin next to those edges. The
// ray response itself is checked at every unambiguous sample centre.
const mesh=source.replace('radii:"sizes"',
  'mesh:[-0.136,-0.111,0.0,0.136,-0.111,0.0,0.039,0.149,0.0],scales:"stretch",rotations:"spin"')
  .replace('storage sizes:[f32;257]',`storage sizes:[f32;257]
storage stretch:[vec4;257]
storage spin:[vec4;257]
compute stretchEach(i) tick -> stretch {
  let x=if i%2==0 {-1.15} else {1.0}
  return vec4(x,0.85+0.25*options[0].z,1.0,1.0)
}
compute turnEach(i) tick -> spin {
  return if i%3==2 {vec4(0.0,0.0,0.0,1.0)} else {vec4(0.0,0.0,0.6,0.8)}
}`);

function triangles(wide){
  const image=new Float64Array(channels);
  const uncertain=new Uint8Array(320*180),edge=new Uint8Array(320*180);
  for(let i=0;i<=256;i++){
    if(i===255)continue;
    const u=i%17,v=Math.floor(i/17),cx=i===256?160:40+15*u,cy=i===256?90:160-10*v;
    const zoom=180/(i===256?8:5+i%3);
    const cs=i%3===2?1:.28,sn=i%3===2?0:.96;
    const vertices=[[-.136,-.111],[.136,-.111],[.039,.149]].map(([x,y])=>{
      x*=i%2?1:-1.15;
      y*=wide?1.1:.85;
      return [cx+zoom*(cs*x-sn*y),cy-zoom*(sn*x+cs*y)];
    });
    const tint=i===256?[.8125,.1875,.03125]:i===127?[.0625,.4375,.875]:[.0625+u/32,.375,.625-v/32];
    const alpha=i===256 ? .625 : .5;
    for(let y=cy-10;y<cy+11;y++)for(let x=cx-10;x<cx+11;x++){
      const distance=vertices.map(([a,b],k)=>{
        const [c,d]=vertices[(k+1)%3],dx=c-a,dy=d-b;
        return ((x+.5-a)*dy-(y+.5-b)*dx)/Math.hypot(dx,dy)*(i%2?1:-1);
      });
      const p=320*y+x,q=Math.min(...distance);
      if(Math.abs(q)<.6)edge[p]=1;
      if(Math.abs(q)<.001)uncertain[p]=1;
      if(q<0)continue;
      for(let c=0;c<3;c++){
        const j=3*p+c;
        image[j]=alpha*(.25+.75/Math.sqrt(5))*tint[c]+(1-alpha)*image[j];
      }
    }
  }
  const color=(x,y)=>{
    const j=320*y+x;
    return uncertain[j]?null:image.subarray(3*j,3*j+3);
  };
  return {color,edge};
}

test('07.03 cloud meshes retain signed instance scale, quaternion rotation and lighting',async t=>{
  const run=await harness(t);
  await run({source:mesh},async p=>{
    const hashes=[];
    await p.ev('wl.step(1)');
    for(const wide of [false,true]){
      if(wide)await tap(p,'Space');
      const a=await linearFrame(p,full);
      const {color,edge}=triangles(wide);
      const hash=digest(a.rgba);
      hashes.push(hash);
      checkLinear(t,a,color,{mesh:true,wide,hash},channels-150);
      await tap(p,'KeyD');
      compare(t,a,await linearFrame(p,full),{mesh:true,unfolded:true,wide},edge);
      await tap(p,'KeyD');
    }
    assert.notEqual(hashes[0],hashes[1]);
    await tap(p,'KeyR');
    assert.equal(digest(await p.pixels()),hashes[0]);
    assert.equal(await p.ev('wl.world.compute.stats.downloaded'),0);
  });
});

// The whole viewport is strictly inside this square. A zero barycentric
// edge must be owned by one triangle, even if the two windings differ.
test('07.03 two cloud triangles contribute exactly once at their shared diagonal',async t=>{
  const run=await harness(t);
  for(const flip of [false,true]){
    const second=flip?'-6,-6,0, -6,6,0, 6,6,0':'-6,-6,0, 6,6,0, -6,6,0';
    const square=source.replace(/cloud \{count:[\s\S]*?material Mirror/, `cloud {count:1,origin:[0,0,4.004],extent:[0,0,0],
  color:[0.875,0.5,0.25,0.5],additive:${flip},
  mesh:[-6,-6,0, 6,-6,0, 6,6,0, ${second}]}
state direct:bool=false
state screen:bool=false
material Mirror`);
    await run({source:square},async p=>{
      const frame=await linearFrame(p,full);
      const rgb=[.875,.5,.25].map(c=>.5*c*(.25+.75/Math.sqrt(5)));
      checkLinear(t,frame,()=>rgb,{seam:true,flip,hash:digest(frame.rgba)},channels);
    });
  }
});

// With a second mirror in z − sign*x = 5.004 the cloud at x = sign*11
// unfolds to a plane exactly 18 units from the virtual eye. A single
// bounce cannot see any of the three off-screen points.
const folded=(sign,bounces)=>source
  .replace('rayTriangles:4','rayTriangles:4,reflectionBounces:'+bounces)
  .replace(/cloud \{count:[\s\S]*?material Mirror/,`cloud {count:3,positions:"centres",colors:"pigments",radius:10.0,additive:false}
storage centres:[vec4;3]
storage pigments:[vec4;3]
compute layout(i) start -> centres {return vec4(${sign*11}.0,1.5*f32(i-1),3.004+2.0*f32(i),1.0)}
compute colorize(i) start -> pigments {return vec4(0.25+0.25*f32(i),0.75,0.5-0.125*f32(i),0.75)}
state direct:bool=false
state screen:bool=false
world {place s.Panel with Mirror at transform(vec3(0.0,0.0,5.004),yaw(${sign*135}deg),vec3(7.0))}
material Mirror`);

function falloff(x,y,r){
  const t=Math.min(1,Math.max(0,(1-Math.hypot(x,y)/r)/.8));
  return t*t*(3-2*t);
}

test('07.03 reflected cloud lens follows a second mirror in either horizontal direction',async t=>{
  const run=await harness(t);
  for(const [sign,bounces] of [[1,1],[1,2],[-1,2]]){
    await run({source:folded(sign,bounces)},async p=>{
      const frame=await linearFrame(p,full);
      checkLinear(t,frame,(x,y)=>{
        if(bounces===2)for(let i=0;i<3;i++){
          const dx=x-159.5-sign*20*(i-1),dy=y-89.5+15*(i-1);
          const alpha=.75*falloff(dx,dy,10);
          if(alpha>0)return [.25+.25*i,.75,.5-.125*i].map(c=>alpha*c);
        }
        return [0,0,0];
      },{sign,bounces,hash:digest(frame.rgba)},channels);
    });
  }
});

// This sheet intersects the outgoing ray once. Only the rear disc can
// be attenuated by the sheet. The larger ring of the rear disc and the
// overlap at the centre distinguish attenuation from lost intersections.
const sheet=additive=>source
  .replace('rayTriangles:4','rayTriangles:4,reflectionLayers:1')
  .replace(/cloud \{count:[\s\S]*?material Mirror/,`cloud {count:2,positions:"centres",colors:"pigments",radii:"sizes",additive:${additive}}
storage centres:[vec4;2]
storage pigments:[vec4;2]
storage sizes:[f32;2]
compute layout(i) start -> centres {return vec4(0.0,0.0,3.004+2.0*f32(i),1.0)}
compute colorize(i) start -> pigments {
  return if i==0 {vec4(0.875,0.125,0.0625,0.5)} else {vec4(0.125,0.25,0.875,0.75)}
}
compute width(i) start -> sizes {return 21.0+15.0*f32(i)}
state direct:bool=false
state screen:bool=true
material Mirror`)
  .replace('material Back {','material Back blend two_sided {')
  .replace('glow:vec3','opacity:0.375,glow:vec3');

test('07.03 a blend sheet splits the reflected cloud into near and far intervals',async t=>{
  const run=await harness(t);
  for(const additive of [false,true]){
    await run({source:sheet(additive)},async p=>{
      const frame=await linearFrame(p,full);
      checkLinear(t,frame,(x,y)=>{
        const near=.5*falloff(x-159.5,y-89.5,21),far=.75*falloff(x-159.5,y-89.5,36);
        return [.875,.125,.0625].map((c,k)=>{
          const transmitted=.375*[1/16,1/32,1/64][k]+.625*far*[.125,.25,.875][k];
          return near*c+(additive?1:1-near)*transmitted;
        });
      },{sheet:true,additive,hash:digest(frame.rgba)},channels);
    });
  }
});
