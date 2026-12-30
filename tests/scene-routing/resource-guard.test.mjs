// The CPU recording device can deliver validation after queue completion.
// Hold a real first-view allocation, then vary which lease still owns it.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';
async function until(f){
  for(let i=0;i<2000&&!f();i++)await turn();
  assert.ok(f());
}
function delay(dev,geometry=false){
  const gate=Promise.withResolvers();
  const target=geometry?dev:dev.queue,name=geometry?'createBuffer':'writeTexture';
  const original=target[name];
  target[name]=function(d,...args){
    if(geometry?d.mappedAtCreation:d.texture.width===7){
      gate.issued=true;
      dev.gate=gate.promise;
      target[name]=original;
    }
    return original.call(this,d,...args);
  };
  return gate;
}
for(const release of [false,true]){
  const options={manual:!release,diagnostics:true};
  const {html}=pack(fixture({release}));
  for(const mode of ['accept','geometry','image','loss']){
    let gate,initial,settled=false;
    const failure=Error('late '+mode);
    const page=player(html,{...options,onDevice:(driver,i)=>{
      if(i)return;
      initial=driver;
      gate=delay(driver.dev,mode==='geometry');
    }});
    page.then(()=>{settled=true;},()=>{settled=true;});
    await until(()=>gate?.issued);
    await turn();await turn();
    assert.equal(settled,false,'a queue callback cannot certify valid resources');
    if(mode==='accept'){
      const now=performance.now();
      gate.resolve(null);
      const {wl}=await page;
      const t=wl.diagnostics().interaction;
      assert.ok(t.startupQueueDoneAt>0&&t.startupQueueDoneAt<=now&&now<=t.readyAt);
      assert.equal(wl.scenes.report().device.scenes,1);
    }else if(mode==='loss'){
      initial.dev.destroy();
      await until(()=>settled);
      const {wl,opened}=await page;
      assert.equal(opened.length,2);
      gate.reject(failure);await turn();
      assert.equal(wl.diagnostics().failures.length,0);
      assert.equal(wl.scenes.report().device.scenes,1);
    }else{
      gate.resolve(failure);
      await assert.rejects(page,e=>e===failure);
      await until(()=>initial.counts.destroy===1);
    }
  }
  const patch=(s,child)=>child?s:s.replace('place asset.Block with Finish','place asset.Block with asset.Brushed')
    .replace('for k in 0..5 {','if localKeys==1 { for k in 0..5 {').trimEnd()+'\n}';
  const delayed=pack(fixture({patch,release})).html;
  if(!release){
    const {wl,key,opened:[d]}=await player(delayed,options);
    const write=d.dev.queue.writeTexture;
    d.dev.queue.writeTexture=function(desc,...rest){
      if(desc.texture.width===7)throw Error('initial texture failed during readback');
      return write.call(this,desc,...rest);
    };
    key('Space');wl.step(1);
    const result=await wl.pixels();
    assert.equal(result.code,'E_GPU_NOT_READY');
    const phase=wl.io.read().phase;
    wl.step(1);assert.equal(wl.io.read().phase,phase);
    assert.equal(wl.trap,'initial texture failed during readback');
    const stats=wl.scenes.report().device;
    assert.equal(stats.failures,1);assert.equal(stats.errorCount,1);
    assert.deepEqual(Array.from(stats.errors),[wl.trap]);
    assert.ok(wl.diagnostics().failures.some(e=>e.context?.stage==='readback'&&e.message===wl.trap));
    await wl.restart();
    assert.ok(wl.renderer.alive);
  }
  for(const mode of ['validation','throw','replaced']){
    const page=await player(delayed,options),{wl,nodes,opened:[d]}=page;
    const failure=Error('active '+mode);
    const gate=delay(d.dev);
    if(mode==='throw'){
      const write=d.dev.queue.writeTexture;
      d.dev.queue.writeTexture=function(desc,...rest){
        if(desc.texture.width===7){
          d.dev.queue.writeTexture=write;
          throw failure;
        }
        return write.call(this,desc,...rest);
      };
    }
    page.key('Space');
    if(release)await page.step();
    else {wl.step(1);wl.frame(0);}
    if(mode==='replaced'){
      nodes.restart.onclick();
      await until(()=>wl.scenes.report().device.scenes===1&&wl.diagnostics().scenes.visit===2&&wl.world);
    }
    gate.resolve(failure);
    await turn();
    const report=wl.diagnostics();
    const stats=wl.scenes.report().device;
    assert.equal(stats.failures,Number(mode!=='replaced'));
    assert.equal(stats.errorCount,stats.failures);
    assert.deepEqual(Array.from(stats.errors),mode==='replaced'?[]:[failure.message]);
    if(mode==='replaced'){
      assert.equal(report.failures.length,0);
      assert.equal(wl.scenes.report().device.scenes,1);
      continue;
    }
    assert.equal(report.failures.at(-1).message,failure.message);
    assert.equal(report.failures.at(-1).context.scene,0);
    assert.equal(report.failures.at(-1).context.stage,mode==='throw'?'frame':'allocation');
    assert.equal(report.losses.length,0);
    assert.equal(nodes.trap.hidden,false);assert.equal(nodes.trapmsg.textContent,failure.message);
    assert.equal(wl.scenes.report().device.scenes,0);
    const phase=wl.io.read().phase;
    if(release)await page.step();else wl.step(1);
    assert.equal(wl.io.read().phase,phase);
    await nodes.restart.onclick();
    await until(()=>wl.scenes.report().device.scenes===1&&wl.world);
    assert.equal(nodes.trap.hidden,true);
    assert.equal(page.opened.length,1);
  }
}
