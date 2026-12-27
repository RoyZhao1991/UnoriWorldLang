import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

// On the first fold the local glow should disappear only if another
// opaque surface contributes. A thin sheet uses the same residual light
// as a miss. The second fold has a different glow so stale replay fails.
const chain=readFileSync(new URL('../acceptance/07/mirror-chain.wl',import.meta.url),'utf8');
const base=chain
  .replace('rayTriangles:10','rayTriangles:16,reflectionLayers:1')
  .replace('0.92,0.96,0.71','1.0,1.0,1.0')
  .replace('albedo:f.tint.xyz','albedo:coating')
  .replace('material Fold {',`input sheets:i32=0
input tintMirror:bool=false
uniform coating:vec3=vec3(1.0)
material Filter blend two_sided {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.32,0.64,0.8),unlit:true,opacity:0.25}}
}
material Fold {`)
  .replace('  let back=',`  coating=if tintMirror {vec3(1.0,0.33,0.71)} else {vec3(1.0)}
  for i in 0..sheets{
    draw s.Panel with Filter at transform(vec3(1.9+0.2*f32(i),0.0,5.0),yaw(-90deg),vec3(2.0,1.5,1.0))
  }
  let back=`);

function expected(x,y,{bounce,sheets,fold,tintMirror}){
  const local=[.04,.12,.26],next=[.27,.06,.025],filter=[.32,.64,.8];
  if(bounce===1)return local;
  // Both sheets precede the second fold, but only one may be consumed.
  // Use the folded eye's dot product with the 45-degree mirror normal.
  const u=(x-159.5)/480,v=(89.5-y)/480;
  const f=(1-(1-u)/(Math.SQRT2*Math.hypot(u,v,1)))**5;
  return local.map((first,k)=>{
    const end=fold&&sheets<2?next[k]:first;
    const incoming=sheets>0 ? .75*end+.25*filter[k] : end;
    const base=tintMirror?[1,.33,.71][k]:1;
    return first+(incoming-first)*(base+(1-base)*f);
  });
}

test('07.03 an intermediate perfect mirror restores local light after miss, cutoff, or a final thin sheet',async t=>{
  const run=await harness(t);
  for(const bounce of [1,2,3]){
    const source=base.replace('reflectionBounces:3','reflectionBounces:'+bounce);
    await run({source},async p=>{
      for(const [sheets,fold,tintMirror] of [
        [0,false,false],[1,false,false],[2,false,false],
        [0,true,false],[1,true,false],[2,true,false],
        [0,true,true],[1,true,true],[1,false,true],[0,false,false]
      ]){
        const input={animate:false,hide:true,sheets,fold,tintMirror};
        await p.ev('wl.io.write('+JSON.stringify(input)+');wl.step(1)');
        const frame=await linearFrame(p,[145,78,175,102]);
        const args={bounce,sheets,fold,tintMirror};
        checkLinear(t,frame,(x,y)=>expected(x,y,args),args,2160);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),4+2*(sheets+Number(fold)));
      }
    });
  }
});

// Without thin sheets both variants use the same geometry-first intersections.
// The second fold is shaded immediately at depth two. At depth three its
// outgoing ray misses, so replay must recover the original hit and direction.
test('07.03 opaque mirror replay preserves world position, view, UV and local light',async t=>{
  const run=await harness(t);
  const scene=chain
    .replace('0.88,0.74,0.96','1.0,1.0,1.0')
    .replace('0.92,0.96,0.71','1.0,1.0,1.0')
    .replace('vec3(0.27,0.06,0.025)','vec3(0.25+0.3*(f.world.z-5.0),0.32+4.0*f.view.z,0.15+0.55*f.uv.y)')
    .replace('  strength=gain',`  light{at:vec3(4.08,0.1,7.0),color:vec3(0.018,0.012,0.009)*gain,size:0.8,radius:3.5}
  strength=gain`);
  const rect=[145,78,175,102],reference=[];
  for(const bounce of [2,3]){
    const source=scene.replace('reflectionBounces:3','reflectionBounces:'+bounce);
    await run({source},async p=>{
      assert.ok(await p.ev('wl.prog.meta.rayDeferred && !wl.prog.meta.cinema.reflectionLayers'));
      for(const gain of [0,1]){
        const input={animate:false,hide:true,fold:true,gain};
        await p.ev('wl.io.write('+JSON.stringify(input)+');wl.step(1)');
        const frame=await linearFrame(p,rect);
        assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),6);
        if(bounce===2){
          reference.push(frame);
          if(!gain){
            // Unfold both 45-degree mirrors. UV.y runs down the 2.4-unit panel.
            checkLinear(t,frame,(x,y)=>{
              const u=(x-159.5)/480,v=(89.5-y)/480,L=10.996/(1-u);
              return [.25+.3*L*u,.32-4*u/Math.hypot(u,v,1),.15+.55*(.5-L*v/2.4)];
            },{bounce,gain},2160);
          }else{
            let lit=0;
            for(let i=0;i<frame.hdr.length;i++)if(frame.hdr[i]>reference[0].hdr[i]+.01)lit++;
            assert.ok(lit>100,`only ${lit} channels responded to the local lamp`);
          }
          continue;
        }
        const expected=reference[gain];
        let i=0;
        for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++)for(let k=0;k<3;k++){
          const pixel=(y*320+x)*4+k,at=`gain=${gain} pixel=(${x},${y}) channel=${k}`;
          assert.equal(frame.hdr[i],expected.hdr[i],'HDR '+at);
          assert.equal(frame.rgba[pixel],expected.rgba[pixel],'display '+at);
          i++;
        }
      }
    });
  }
});
