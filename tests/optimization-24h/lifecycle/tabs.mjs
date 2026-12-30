// Execute a real visibility transition in an isolated Chrome profile. Pass
// a compatible, archived compiler directory to observe older host behavior.
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {launch} from '../../browser.mjs';
import {compile} from '../../../src/compile.mjs';

const historical=process.argv[2]==='--previous'?process.argv[3]:null;
if(process.argv[2]==='--previous')assert.ok(historical,'--previous requires a source tree');
const {webPage}=historical?await import(pathToFileURL(resolve(historical,'src/web.mjs'))):await import('../../../src/web.mjs');
const dir=mkdtempSync(join(tmpdir(),'wl-visibility-'));
const browser=await launch({width:640,height:360,developer:false});
const fixture=name=>compile(fileURLToPath(new URL(name,import.meta.url)),{portable:true});
try{
  for(const mode of ['vector','world','paused','manual']){
    const c=fixture(mode==='vector'?'clock.wl':'../device-resume/hold.wl');
    const file=join(dir,mode+'.html');
    writeFileSync(file,webPage(c));
    const p=await browser.page(pathToFileURL(file).href+'?size=640x360&manual=1');
    await p.ready(30000);
    const vector=mode==='vector',paused=mode==='paused',manual=mode==='manual';
    if(paused)await p.ev('wl.world.pause()');
    await p.ev(`(()=>{
      window.transitions=[];
      window.snapshot=()=>({time:performance.now(),hidden:document.hidden,steps:${vector?'wl.io.read().steps':'wl.state("hold.steps")'},
        paused:wl.world?.paused,frames:wl.intervals.length});
      document.addEventListener('visibilitychange',()=>{
        transitions.push({...snapshot(),event:'visibility'});
        if(!document.hidden)requestAnimationFrame(()=>{
          transitions.push({...snapshot(),event:'frame'});
        });
      });
      ${manual?'':'wl.start()'}
      return true;
    })()`);
    if(vector){
      await p.key('KeyW',true);
      await p.mouse('mousePressed',230,112,{button:'left',buttons:1,clickCount:1});
      await p.mouse('mouseMoved',238,116,{button:'left',buttons:1});
    }
    if(!manual)await p.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
    const other=await browser.page('about:blank');
    await browser.wait(350);
    const during=await p.ev('snapshot()');
    assert.equal(during.hidden,true,'background transition did not occur');
    await p.cdp('Page.bringToFront');
    await p.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true)))))');
    const {transitions,active,io,agent,device}=await p.ev(`({transitions,active:snapshot(),io:wl.io?.read(),agent:navigator.userAgent,device:wl.renderer?.info})`);
    const [a,b,first]=transitions;
    assert.deepEqual(transitions.map(x=>[x.event,x.hidden]),[['visibility',true],['visibility',false],['frame',false]]);
    const hiddenMs=b.time-a.time;
    const elapsed=first.time-b.time;
    const ticks=first.steps-b.steps;
    console.log(JSON.stringify({mode,hiddenMs,elapsed,ticks,during,transitions,active,io,agent,device}));
    assert.ok(hiddenMs>=300);
    assert.equal(a.steps,during.steps);
    assert.equal(a.steps,b.steps);
    assert.equal(a.frames,b.frames);
    if(!historical){
      assert.ok(ticks<=Math.ceil(elapsed*60/1000),'no hidden interval in the first active step');
      if(vector){
        assert.deepEqual([io.presses,io.releases,io.drags,io.cancelled,io.clicks],[1,1,1,1,0]);
        assert.ok(io.earned<=a.steps);
      }else{
        assert.equal(active.paused,paused);
        assert.ok(!device.fallback);
        if(paused||manual)assert.equal(active.steps,0);
        if(manual)assert.equal(active.frames,0);
      }
    }
    assert.deepEqual(p.errors(),[]);
    await other.close();await p.close();
  }
}finally{
  await browser.close();
  rmSync(dir,{recursive:true,force:true});
}
