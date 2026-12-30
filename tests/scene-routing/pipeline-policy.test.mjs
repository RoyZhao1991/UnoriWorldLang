// Same linked program, two module budgets. This is a recorder, not GPU timing.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {webcrypto} from 'node:crypto';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';

function extra(count){
  const materials=[],draw=[];
  for(let i=0;i<count;i++){
    materials.push('material Coat'+i+' { surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,rough:0.'+(40+i)+'}} }');
    draw.push('place asset.Block with Coat'+i+' at transform(vec3('+i+'.0,0.7,0.0),NO_ROTATION,vec3(0.3)) tint vec4(#39b9ab,1.0)');
  }
  return text=>text.replace('world {',[...materials,'world {',...draw].join('\n'));
}
for(const [release,count] of [[false,0],[false,9],[true,9]]){
  const {html,pages}=pack(fixture({release,patch:extra(count)}),release);
  for(const native of [false,true]){
    const userAgent='AppleWebKit/605.1.15'+(native?' Chrome/159.0':'');
    const page=await player(html,{manual:!release,diagnostics:true,userAgent});
    const {wl,opened}=page;
    page.context.crypto=webcrypto;
    page.context.fetch=async name=>{
      assert.ok(pages.has(name));return new Response(pages.get(name));
    };
    const report=()=>wl.scenes.report().device.compilation;
    const enter=async id=>{
      page.key('Digit'+id);
      if(release)await page.step();else wl.step(1);
      await wl.scenes.settled();
      assert.equal(wl.scenes.report().current,id);
    };
    assert.equal(report().lookups,0);
    await enter(1);
    assert.equal(report().hits,0);
    const active=!native&&count>0;
    assert.equal(report().entries>0,active);
    await enter(0);
    const prior=wl.diagnostics().programs;
    await enter(1);
    const next=wl.diagnostics();
    assert.ok(next.programs.modules>prior.modules,'module creation and validation still run');
    if(active){
      const d=report();
      assert.ok(d.renderHits>0&&d.computeHits>0);
      assert.equal(d.hits,d.renderHits+d.computeHits);
      assert.ok(next.programs.peakUses<=8);
      for(const [key,kind] of [['renderHits','render'],['computeHits','compute']])
        assert.equal(next.devices[0].caches['published_'+kind].hits,d[key]);
      if(!release){
        opened[0].dev.destroy();
        for(let n=0;n<2000&&!wl.recovered;n++)await turn();
        await wl.scenes.settled();
        assert.equal(opened.length,2);
        assert.equal(wl.recovered,1);
        assert.equal(report().hits,0);
        assert.equal(report().entries,0);
      }
    }else assert.equal(report().lookups,0);
  }
}
