import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';

const source=new URL('../acceptance/07/relay-indirect.wl',import.meta.url);
const defaults={power:4,paint:[.75,.1875,.0625],shift:0,relay:true,blocker:0,cameraX:0};
const decode=Array.from({length:256},(_,i)=>{
  const x=i/255;
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
});

// Independent binary64 solution for the specified sampling rule. Use the
// continuous rectangles, with no access to object transforms, triangles,
// BVH, material functions or shader source. No +Z ray from the receiver
// can reach the source at z=-1 without first striking the relay.
const slopes=Array.from({length:16},(_,k)=>{
  const f=(k+.5)/16,r=Math.sqrt(f/(1-f)),a=k*Math.PI*(3-Math.sqrt(5));
  return [r*Math.cos(a),r*Math.sin(a)];
});
function paths(x,y,{shift,relay,blocker}){
  const hits=[];
  if(!relay)return hits;
  for(const [i,[u,v]] of slopes.entries()){
    const tx=x+4*u,ty=y+4*v;
    if(tx<1||tx>11||Math.abs(ty)>5)continue;
    const bx=x+3.5*u,by=y+3.5*v;
    if(blocker===1&&bx>=.5&&bx<=11.5&&Math.abs(by)<=5.5)continue;
    // At the downward-facing card the tangent is -X and bitangent is +Y.
    const [a,b]=slopes[(11*i+7)%16];
    const ex=tx-5*a,ey=ty+5*b;
    if(ex<7+shift||ex>15+shift||Math.abs(ey)>12)continue;
    const sx=tx-4.5*a,sy=ty+4.5*b;
    if(blocker===2&&sx>=6&&sx<=15&&Math.abs(sy)<=12)continue;
    hits.push(i);
  }
  return hits;
}

function measure(frame,params){
  const {cameraX:c,paint,power}=params;
  const rgb=[0,0,0],expected=[0,0,0];
  let maxError=0;
  for(let y=82;y<98;y++)for(let x=152;x<168;x++){
    // Intersect the pinhole ray with the visible z=0 card. Focal length
    // is 180 pixels, and the camera looks from (c,0,2) at the origin.
    const u=(x-159.5)/180,v=(89.5-y)/180,t=2/(2+c*u);
    const n=paths(c+(2*u-c)*t,v*Math.hypot(2,c)*t,params).length;
    for(let k=0;k<3;k++){
      const want=.8*paint[k]*power*n/16;
      const got=decode[frame[4*(320*y+x)+k]];
      rgb[k]+=got/256;expected[k]+=want/256;
      maxError=Math.max(maxError,Math.abs(got-want));
    }
  }
  return {rgb,expected,maxError};
}

test('07.02 a visible card requires both offscreen segments, with independent blocker, material and camera controls',async t=>{
  assert.deepEqual(paths(0,0,defaults),[5,13]);
  assert.deepEqual(paths(0,0,{...defaults,shift:4}),[5]);
  const run=await harness(t);
  await run(source,async p=>{
    async function sample(name,patch={}){
      const params={...defaults,...patch};
      await p.ev(`(async()=>{wl.io.write(${JSON.stringify(params)});await wl.step(1);return true})()`);
      const frame=await p.pixels();
      const [view,triangles,errors]=await p.ev('[wl.stats().views[0],wl.world.cinema.stats.rayTriangles,wl.renderer.errors]');
      assert.deepEqual(errors,[]);
      assert.deepEqual([view.instances,view.triangles],[1,2],name+' must show only the receiver');
      const tiles=1+8+(params.relay?4:0)+(params.blocker===1?16:params.blocker===2?12:0);
      assert.equal(triangles,2*tiles,name+' must keep all offscreen triangles');
      const {rgb,expected,maxError}=measure(frame,params);
      t.diagnostic(JSON.stringify({name,triangles,rgb,expected,maxError}));
      // Linear output, sRGB transfer, 8-bit dither and half-float intermediates.
      assert.ok(maxError<.015,name+' diverged from the two-segment reference');
      return {frame,rgb};
    }
    const base=await sample('baseline');
    assert.ok(base.rgb[0]>.25&&base.rgb[0]>base.rgb[1]*3);
    const moved=await sample('camera',{cameraX:.2});
    assert.ok(Math.abs(moved.rgb[0]-base.rgb[0])<.01);
    const cool=await sample('relay paint',{paint:[.0625,.1875,.75]});
    assert.ok(cool.rgb[2]>.25&&cool.rgb[2]>cool.rgb[0]*8);
    const half=await sample('half emission',{power:2});
    const shifted=await sample('one of two paths',{shift:4});
    for(const r of [half,shifted])assert.ok(Math.abs(r.rgb[0]*2-base.rgb[0])<.01);
    for(const [name,patch] of [
      ['source off',{power:0}],['source moved',{shift:42}],['relay removed',{relay:false}],
      ['black relay',{paint:[0,0,0]}],['receiver to relay blocked',{blocker:1}],
      ['relay to emitter blocked',{blocker:2}]
    ]){
      const {rgb}=await sample(name,patch);
      assert.ok(Math.max(...rgb)<.001,name+' leaked light');
    }
    assert.ok(base.frame.equals((await sample('replay')).frame));
  });
  // Identical geometry, same material functions and no secondary material
  // evaluation. A direct or screen-space leak would light this control.
  const disabled=readFileSync(source,'utf8').replace('rayMaterials:true','rayMaterials:false');
  await run({source:disabled},async p=>{
    await p.ev('wl.step(1)');
    const control=measure(await p.pixels(),defaults);
    assert.ok(Math.max(...control.rgb)<.001);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  });
});
