import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';
import {readFileSync} from 'node:fs';

const file=new URL('../acceptance/07/displaced-reflection.wl',import.meta.url);
const decode=x=>x<11?x/3294.6:((x/255+.055)/1.055)**2.4;
const frame=async(p,patch)=>{
  await p.ev('wl.io.write('+JSON.stringify(patch)+');wl.step(1)');
  return p.pixels();
};
function compare(t,a,offset,shear,gain){
  let worst=0,interior=0,exterior=0,total=0;
  for(let y=66;y<114;y++)for(let x=104;x<216;x++){
    const px=(x-159.5)*6.996/180,py=(89.5-y)*6.996/180;
    const u=.5+(offset-1.25+shear*py/1.36-px)/.76,v=.5-py/1.36;
    const margin=Math.min(u,1-u,v,1-v);
    if(Math.abs(margin)<.01)continue;
    const color=margin>0?[u,v,.5+.2*px]:[0,0,0];
    if(margin>0)interior++;else exterior++;
    for(let k=0;k<3;k++){
      const e=Math.abs(decode(a[(y*320+x)*4+k])-gain*color[k]);
      worst=Math.max(worst,e);total+=e;
    }
  }
  const mean=total/(3*interior);
  t.diagnostic(JSON.stringify({offset,shear,gain,interior,exterior,worst,mean}));
  assert.ok(interior>610&&exterior>4500);
  assert.ok(worst<.012&&mean<.0025);
}
for(const bounces of [1,2])test('07.03 secondary vertex evaluation moves beyond a leaf and its parent, interpolates post-displacement attributes and reuses the tree ('+bounces+' segments)',async t=>{
  const run=await harness(t);
  const source=readFileSync(file,'utf8').replace('cinema {','cinema {reflectionBounces:'+bounces+',');
  await run({source},async p=>{
    const stats=()=>p.ev('({...wl.world.cinema.stats,draws:wl.stats().views[0].instances})');
    const initial=await frame(p,{});compare(t,initial,0,0,1);
    let previous=await stats();assert.ok(previous.rayRefits>=1);
    for(const [offset,shear,gain,changed] of [[2.5,.8,1,true],[2.5,.8,.25,false],[1.25,-.7,.8,true],[.5,.4,1,true],[0,0,1,true]]){
      const a=await frame(p,{offset,shear,gain});compare(t,a,offset,shear,gain);
      const next=await stats();
      assert.equal(next.draws,1);
      assert.equal(next.rayBuilds,previous.rayBuilds);
      assert.equal(next.rayRefits,previous.rayRefits+Number(changed));
      assert.equal(next.rayVertexPasses,next.rayRefits);
      previous=next;
      if(!offset)assert.deepEqual(a,initial);
    }
  });
});
test('07.03 a secondary varying can change without any positional refit',async t=>{
  const run=await harness(t);
  const source=readFileSync(file,'utf8').replace(/  displace\(v\).*\n/,'').replace('0.2*v.world.x','0.2*v.world.x+0.1*move');
  await run({source},async p=>{
    const start=await frame(p,{});compare(t,start,0,0,1);
    const after=await frame(p,{offset:2});
    const k=(90*320+127)*4;
    assert.ok(Math.abs(decode(after[k+2])-decode(start[k+2])-.2)<.01);
    const stats=await p.ev('wl.world.cinema.stats');
    assert.equal(stats.rayRefits,0);assert.ok(stats.rayVertexPasses>=2);
  });
});
test('07.03 a pure displacement needs no extra vertex attribute storage',async t=>{
  const run=await harness(t);
  const source=readFileSync(file,'utf8').replace(/  varying\(v\).*\n/,'').replace('f.attr.xyz','vec3(f.uv,0.5+0.2*f.world.x)');
  await run({source},async p=>compare(t,await frame(p,{offset:2.5,shear:-.6}),2.5,-.6,1));
  await run(file,async p=>assert.ok(await p.ev('!wl.prog && document.getElementById("trap").hidden')),true);
});
