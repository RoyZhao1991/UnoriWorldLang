// Live host playback, browser clock and ordinary input listeners. No manual
// steps, camera writes, GPU fences, timestamp overrides or frame readback.
// Reproduce the same gestures, not bit-identical simulation ticks.
import {launch} from './browser.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [oldPath,newPath,gesture,size='1920x1080',duration='8',mode='fixed']=process.argv.slice(2);
assert.ok(mode==='fixed'||mode==='auto');
const [width,height]=size.split('x').map(Number),seconds=Number(duration);
assert.ok(['walk','wheel'].includes(gesture)&&seconds>=3&&seconds<=20);
async function playback(gesture,duration,auto){
  const canvas=document.getElementById('gpu');
  const tick=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  const walk=gesture==='walk';
  const position=()=>walk?wl.state('main.here')[2]:wl.state('main.distanceTo');
  const key=(code,down)=>dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code,cancelable:true}));
  const timestamps=[],poses=[],sizes=[],wait=await tick();
  while((await tick())-wait<600){}
  const initial=position(),start=performance.now();
  let previous=0;
  wl.cpu.length=wl.intervals.length=0;
  if(walk)key('KeyW',true);
  for(;;){
    const now=performance.now(),elapsed=(now-start)/1000;
    if(elapsed>=duration)break;
    // Two cycles, each travelling from the initial camera to a close-up and back.
    if(!walk){
      const offset=510*(Math.cos(elapsed*4*Math.PI/duration)-1);
      canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:offset-previous,clientX:innerWidth/2,clientY:innerHeight/2,cancelable:true}));
      previous=offset;
    }
    await tick();
    timestamps.push(performance.now()-start);
    poses.push(position());
    if(auto)sizes.push([canvas.width,canvas.height,wl.renderScale]);
  }
  if(walk)key('KeyW',false);
  const result={timestamps,sizes,initial,lowest:Math.min(...poses),highest:Math.max(...poses),
    cpu:wl.cpu.slice(),intervals:wl.intervals.slice(),scale:wl.renderScale,
    size:[canvas.width,canvas.height],lost:wl.lost,trap:wl.trap,
    pagesFailed:wl.prog.sections.detail?.stats.failed??0,adapter:wl.renderer.info,errors:wl.renderer.errors};
  wl.stop();
  return result;
}
const paths={base:oldPath,current:newPath};
const report={when:new Date().toISOString(),gesture,size,seconds,mode,hashes:{},runs:[]};
for(const [version,path] of Object.entries(paths))report.hashes[version]=createHash('sha256').update(readFileSync(path)).digest('hex');
const b=await launch({width,height,developer:false});
try{
  for(const version of ['base','current','current','base']){
    const url=pathToFileURL(paths[version]).href;
    const p=await b.page(mode==='auto'?'about:blank':url+'?size='+size);
    if(mode==='auto'){
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      await p.cdp('Page.navigate',{url});
    }
    await p.ready(45000);
    const result=await p.ev(`(${playback})('${gesture}',${seconds},${mode==='auto'})`,45000);
    if(mode==='fixed'){
      assert.deepEqual(result.size,[width,height]);assert.equal(result.scale,1);
    }else{
      assert.equal(await p.ev("!navigator.onLine&&!location.search"),true);
      assert.equal(result.sizes.length,result.intervals.length);
      assert.ok(result.sizes.length&&result.sizes.every(([w,h,z])=>z>0&&z<=1&&w>0&&w<=width&&h>0&&h<=height));
    }
    assert.equal(result.adapter.fallback,false);
    assert.deepEqual([...result.errors,...p.errors()],[]);
    assert.ok(!result.trap&&!result.lost&&!result.pagesFailed);
    assert.ok(result.initial-result.lowest>1,'camera did not travel');
    assert.equal(result.timestamps.length,result.intervals.length);
    assert.equal(result.timestamps.length,result.cpu.length);
    report.runs.push({version,...result});
    console.error(gesture,version,result.timestamps.length,result.intervals.filter(x=>x>25).length,result.lowest);
    await p.ev('wl.renderer.destroy()');await p.close();
  }
  console.log(JSON.stringify(report));
}finally{await b.close()}
