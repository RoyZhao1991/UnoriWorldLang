// Validate that each inspection artifact boots and exposes matching readback
// shapes through the real loader. The CPU recorder does not rasterize. Never
// use these bytes for a browser quality claim or for real timing observations.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {player} from './player.mjs';
const base=process.argv[2];
for(const role of ['root','guest','linked']){
  const html=readFileSync(join(base,role+'.html'),'utf8').split('<pre hidden id="report">')[0];
  assert.ok(!html.includes('await import('));
  for(const packed of [false,true]){
    const {wl,key,nodes,opened}=await player(html,{manual:false,packed});
    const sizes=async()=>{
      wl.frame(0);
      assert.equal((await wl.pixels()).byteLength,128*72*4);
      const hdr=await wl.renderer.readRadiance();assert.equal(hdr.bytes.byteLength,128*72*(packed?4:8));
      await wl.scenes?.settled();
      assert.ok(!wl.trap&&wl.renderer.alive);
      assert.equal(wl.renderer.errors.length,0);
    };
    await sizes();
    if(role==='linked'){
      for(const [id,title] of [[2,'温度变化'],[1,'容量增长'],[0,'温度变化']]){
        key('Digit'+id);wl.step(1);await wl.scenes.settled();
        if(id===2)assert.equal(wl.scenes.report().lastError.code,'WORLD_BUDGET');
        assert.equal(wl.scenes.report().current,id===2?0:id);
        assert.equal(nodes.hud.children[1].textContent,title);
        await sizes();
      }
      assert.equal(opened.length,1);
      assert.equal(wl.scenes.report().changes,2);
      assert.equal(wl.scenes.report().device.created,3);
      for(const id of [1,0])for(const kind of ['staged','published']){
        const label='wl-'+kind+'-'+id;
        assert.ok(performance.getEntriesByName(label).length>0);
        performance.clearMarks(label);
      }
    }
  }
  console.log(role,'readback shapes and ownership checked');
}
