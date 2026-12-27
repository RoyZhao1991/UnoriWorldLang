import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {source,scene,screen,defaults,srgb} from './picklayers-wl-reference.mjs';

function compareFrame(px,cast){
  let max=0,total=0,over=0;
  for(let y=0;y<180;y++)for(let x=0;x<320;x++){
    const {color}=cast(screen(x,y)),k=4*(320*y+x);
    const delta=Math.max(...color.slice(0,3).map((v,i)=>Math.abs(srgb(v)-px[k+i])));
    max=Math.max(max,delta);total+=delta;
    if(delta>1)over++;
  }
  return {mean:total/57600,max,over};
}

test('09.04 identical WL paths for nested ray selection and pixel output, validated against analytic planes',async t=>{
  await (await harness(t))(source,async p=>{
    const bytes=()=>p.ev('wl.world.compute.stats.downloaded');
    const queries=[],frames=[];
    let maxDist=0,maxColor=0,total=0;
    async function probe(changes={}){
      const expected=scene(changes)();
      const before=await bytes();
      const r=await p.ev(`(async()=>{
        wl.io.write(${JSON.stringify({...defaults,...changes})});
        await wl.step(1);
        return {...wl.io.read(),events:wl.state('mesh-layer.events')};
      })()`);
      assert.equal(await bytes()-before,240);
      assert.deepEqual(r.ids,expected.ids);
      assert.deepEqual(r.counts,expected.counts);
      assert.equal(r.color[3],expected.color[3]);
      for(let i=0;i<3;i++)maxColor=Math.max(maxColor,Math.abs(r.color[i]-expected.color[i]));
      for(let k=0;k<12;k++){
        const h=r.events.slice(4*k,4*k+4),e=expected.path[k]??[-1,0,0,0];
        assert.deepEqual([h[0],h[2],h[3]],[e[0],e[2],e[3]],JSON.stringify({changes,k,h,e}));
        maxDist=Math.max(maxDist,Math.abs(h[1]-e[1]));
      }
      queries.push({changes,ids:r.ids,counts:r.counts,color:r.color,events:r.events.slice(0,r.counts[0]*4)});
      total++;
      return r;
    }
    const original=await probe();
    const base=await p.pixels();
    assert.deepEqual(original.ids,[0,1,2,3]);
    assert.deepEqual((await probe({layers:16})).ids,[-1,-1,-1,-1]);
    assert.equal(await p.ev('wl.state("mesh-layer.params")[11]'),0);
    assert.equal(base.equals(await p.pixels()),true);
    assert.deepEqual((await probe({layers:16,through:true})).ids,[4,-1,-1,-1]);
    assert.deepEqual((await probe({through:true})).counts,[7,5,0,0]);
    // Through selection can reveal a covered object but cannot recolor the display.
    assert.equal(base.equals(await p.pixels()),true);
    await probe({cutoff:.2});
    const shifted=await probe({shutter:3});
    assert.deepEqual(shifted.ids,[0,1,2,4]);
    assert.equal(await p.ev('wl.state("mesh-layer.params")[11]'),1);
    const moved=await p.pixels();
    const cursor=screen(172,86);
    const bent=await probe({cursor});
    assert.deepEqual(bent.ids,[0,1,2,3]);
    assert.equal(await p.ev('wl.state("mesh-layer.params")[11]'),1);
    await p.pixels();
    const sample=await p.ev('wl.world.compute.read("image",320*86+172,1).then(a=>Array.from(a))');
    assert.deepEqual(sample,bent.color);
    const air={glass:1,core:1};
    assert.deepEqual((await probe({...air,cursor})).ids,[0,1,2,4]);
    const clear=await p.pixels(),k=4*(320*86+172);
    assert.ok(Math.abs(base[k]-clear[k])>24);
    for(const [name,pixels,settings] of [['glass',base,{}],['air',clear,air],['shutter moved',moved,{shutter:3}]]){
      const result=compareFrame(pixels,scene(settings));
      frames.push({name,width:320,height:180,...result});
      t.diagnostic(name+' '+JSON.stringify(result));
      assert.ok(result.mean<.3&&result.over<=30);
    }
    await probe({cursor:screen(120,53)}); // One internal reflection, then escape.
    await probe({cursor:screen(177,68)}); // Bounded at twelve encounters.
    await probe({segments:3});
    await probe({depth:1});
    await probe({offset:1.2,cursor:screen(201,71)}); // Non-nested solids.
    await probe({cursor:screen(12,18)});
    await probe({cursor:[4,8]});
    await p.ev(`wl.push('pointer',1,${cursor[0]},${cursor[1]},0,0,0);true`);
    const clicked=await p.ev('(async()=>{await wl.step(1);return wl.io.read()})()');
    assert.deepEqual(clicked.ids,bent.ids);
    assert.deepEqual(clicked.color,bent.color);
    t.diagnostic(JSON.stringify({total,maxDist,maxColor}));
    assert.ok(maxDist<.0002&&maxColor<.00001);
    assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
    assert.deepEqual(p.errors(),[]);
    if(process.env.EVIDENCE)writeFileSync(process.env.EVIDENCE,JSON.stringify({
      gpu:await p.ev('wl.renderer.info'),reference:'binary64 world-space rectangles',
      total,maxDist,maxColor,bytesPerQuery:240,frames,defaults,queries
    },null,2)+'\n');
  });
});
