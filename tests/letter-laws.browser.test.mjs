import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {launch} from './browser.mjs';
import {ROOT} from './util.mjs';

function inspect(){
  const el=document.querySelector('[data-id=source] [data-run=word]');
  const {fontFamily,color}=getComputedStyle(el);
  return {text:el.textContent,fontFamily,color,issues:wl.io.diagnose(),
    out:wl.io.state().outputs,ink:wl.io.imprint('ink')};
}

test('offline UP keeps its source and changes face, particle motion and local control on both form factors',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-up-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1200,height:720,developer:false});
  t.after(()=>b.close());
  const file=join(ROOT,'examples/letter-laws/main.wl');
  const path=join(dir,'up.html');
  writeFileSync(path,webPage(compile(file,{portable:true,release:true})));
  for(const [width,height] of [[1200,720],[390,844]]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?quality=native'});
      await p.ready(35000);
      assert.equal(await p.ev('!!wl.prog'),false);
      async function snapshot(condition){
        assert.ok(await p.until(condition,12000),condition);
        const r=await p.ev('('+inspect+')()');
        assert.deepEqual(r.issues,[]);
        assert.deepEqual([r.ink.owner,r.ink.run,r.ink.text,r.text,r.ink.status,r.ink.points],
          ['source','word','UP','UP',1,4608]);
        return r;
      }
      const held=await snapshot('wl.io.state().outputs.beadHeight<-.05&&wl.io.state().outputs.authority===3');
      assert.match(held.fontFamily,/Georgia/);
      assert.equal(held.out.spread,0);
      assert.equal(await p.ev('wl.io.state().values.finish'),1);
      const [l,top,w,h]=held.ink.fit;
      const original=png(await p.shot());
      let brass=0;
      for(let j=Math.ceil(height*top);j<height*(top+h);j++){
        for(let i=Math.ceil(width*l);i<width*(l+.73*w);i++){
          const k=(j*width+i)*4,[r,g,b]=original.rgba.subarray(k,k+3);
          if(r>135&&r>1.2*b&&g>65)brass++;
        }
      }
      assert.ok(brass>100,JSON.stringify({brass,width,height}));
      await p.ev('document.querySelector("[data-id=light]").click();true');
      assert.ok(await p.until('wl.io.state().values.finish===0'));
      await b.wait(250);
      const img=png(await p.shot());
      let cyan=0,gold=0;
      for(let j=Math.ceil(height*top);j<height*(top+h);j++)for(let i=Math.ceil(width*l);i<width*(l+w);i++){
        const k=(j*img.width+i)*4,[r,g,b]=img.rgba.subarray(k,k+3);
        if(g>130&&b>130&&b>r+20)cyan++;
        if(r>150&&r>1.25*g&&g>1.5*b)gold++;
      }
      assert.ok(cyan>100&&gold>15,JSON.stringify({cyan,gold}));
      await p.ev('document.querySelector("[data-id=launch]").click();true');
      const up=await snapshot('wl.io.state().outputs.authority===2&&wl.io.state().outputs.height>.1');
      assert.match(up.fontFamily,/Arial/);
      assert.notEqual(up.color,held.color);
      assert.ok(up.out.vertical>0&&up.out.normal<0);
      assert.ok(up.out.spread>up.out.height);
      const back=await snapshot('wl.io.state().outputs.guidance===2&&wl.io.state().outputs.spread===0&&wl.io.state().values.elapsed>3');
      assert.equal(back.out.speed,0);
      assert.equal(back.ink.reads,up.ink.reads);
      await p.ev('document.querySelector("[data-id=drop]").click();true');
      const free=await snapshot('wl.io.state().outputs.authority===0&&wl.io.state().outputs.height<-.02');
      assert.equal(free.out.vertical,free.out.normal);
      assert.equal(free.out.height,free.out.beadHeight);
      assert.equal(free.color,back.color);
      assert.equal(free.fontFamily,back.fontFamily);
      await p.ev('document.querySelector("[data-id=again]").click();true');
      const again=await snapshot('wl.io.state().outputs.authority===3');
      assert.equal(again.out.spread,0);
      assert.equal(await p.ev('wl.io.state().values.finish'),1);
      assert.deepEqual(p.errors(),[]);
      t.diagnostic(JSON.stringify({width,height,brass,cyan,gold}));
    }finally{await p.close();}
  }
});
