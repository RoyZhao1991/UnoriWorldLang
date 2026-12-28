import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const scene=readFileSync(new URL('../acceptance/07/texture-reflection.wl',import.meta.url),'utf8')
  .replace('rayMaterials:true','rayMaterials:true,reflectionLayers:2')
  .replace('material Paint {',`input glyph:i32=0
storage selector:[i32;1] from glyph
storage index:[i32;1]
compute choose(i) tick -> index {return selector[i]}
fn coverage(uv:vec2)->f32{return label_mask("M|O|W",index[0],uv,1.25)}
material Paint two_sided {`)
  .replace('glow:color','opacity:coverage(f.uv),glow:color');
const digest=frame=>createHash('sha256').update(frame).digest('hex');

test('07.03 reflected label cutout can share a group with dynamic paint and a separate GPU index',async t=>{
  const run=await harness(t);
  await run({source:scene},async p=>{
    const hashes=[],coverage=[];
    for(const [glyph,swap] of [[-1,false],[0,false],[1,false],[2,false],[200,false],[2,true],[2,false],[0,false]]){
      await p.ev('wl.io.write('+JSON.stringify({glyph,swap})+');wl.step(1)');
      const {rgba,hdr}=await linearFrame(p,[120,68,200,112]);
      const levels=[0,0,0,0,0];
      for(let i=0;i<hdr.length;i+=3){
        const power=Math.max(hdr[i],hdr[i+1],hdr[i+2]/.72);
        const rank=Math.round(power*4);
        assert.ok(rank>=0&&rank<=4&&Math.abs(power-.25*rank)<.001);
        levels[rank]++;
      }
      assert.ok(levels[0]>500&&levels[4]>70&&levels.slice(1,4).reduce((x,y)=>x+y)>10);
      hashes.push(digest(rgba));
      coverage.push(levels);
    }
    const [low,a,b,c,high,swap,back,first]=hashes;
    assert.equal(low,a);assert.equal(first,a);assert.equal(high,c);assert.equal(back,c);
    assert.equal(new Set([a,b,c,swap]).size,4);
    assert.deepEqual(coverage[3],coverage[5]);
    const stats=await p.ev('({reads:wl.world.compute.stats.downloaded,groups:wl.world.cinema.stats.rayStorageBindings})');
    assert.deepEqual(stats,{reads:0,groups:1});
    t.diagnostic(JSON.stringify({hashes,coverage,stats}));
  });
});
