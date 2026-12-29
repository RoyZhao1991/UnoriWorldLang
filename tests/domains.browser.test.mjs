import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

function inspect(){
  const {outputs:o,index}=wl.io.state(),get=id=>document.querySelector('[data-id="'+id+'"]');
  const rects=['reading','bands','adjust','guide'].map(id=>{
    const r=get(id).getBoundingClientRect();return [r.x,r.y,r.right,r.bottom];
  });
  const chart=wl.io.chart('bands');
  return {index,o,read:get('reading').textContent,guide:get('guide').textContent,
    rects,errors:[...wl.io.diagnose(),...chart.diagnostics],points:chart.points};
}
test('physical keys, output labels and chart stay in sync on wide and narrow displays',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'domains-')),file=join(dir,'offline.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  const c=compile(join(ROOT,'examples/signal-gain/main.wl'),{portable:true,release:true});
  writeFileSync(file,webPage(c));
  for(const [w,h] of [[1280,720],[390,844]]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
      await p.ready(20000);
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      const press=async(code,modifiers=0)=>{
        for(const type of ['keyDown','keyUp'])await p.cdp('Input.dispatchKeyEvent',{type,key:code,code,modifiers});
        await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      };
      for(const [key,i,gain] of [['',1,0],['ArrowRight',2,0],['ArrowUp',2,1],['ArrowRight',0,1],['ArrowLeft',2,1],['Digit0',1,0]]){
        if(key)await press(key);
        const snap=await p.ev('('+inspect+')()');
        if(process.env.WL_DOMAIN_SHOTS&&key==='ArrowUp')writeFileSync(join(process.env.WL_DOMAIN_SHOTS,w+'.png'),await p.shot());
        assert.deepEqual([snap.index,snap.o.band,snap.o.gain],[0,i,gain]);
        assert.equal(snap.read,['低频','中频','高频'][i]+'  ·  '+gain+' dB');
        assert.equal(snap.guide,'→← 选频段，↑↓ 调增益。按 0 复位。');
        assert.deepEqual(snap.errors,[]);
        assert.deepEqual(snap.points.map(x=>x.values[0]),[0,1,2].map(j=>j===i?gain:0));
        for(const [x,y,right,bottom] of snap.rects)
          assert.ok(x>=0&&y>=0&&right>x&&bottom>y&&right<=w+.5&&bottom<=h+.5,JSON.stringify(snap.rects));
      }
      await press('ArrowUp',2);
      assert.equal(await p.ev('wl.io.state().outputs.gain'),0);
      await p.ev('document.querySelector("input").focus()');
      await press('ArrowRight');
      assert.equal(await p.ev('wl.io.state().outputs.band'),1);
      await p.ev('document.activeElement.blur()');
      await press('PageDown');
      assert.ok(await p.until('wl.io.state().index===1',3000));
      await press('PageUp');
      assert.ok(await p.until('wl.io.state().index===0',3000));
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
});
