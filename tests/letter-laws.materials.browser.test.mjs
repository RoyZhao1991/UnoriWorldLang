import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {png} from '../src/image.mjs';
import {ROOT} from './util.mjs';
import {launch} from './browser.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const finishes=['light','metal','glass','water'];
function capture(){
  const q=s=>document.querySelector(s);
  const {values,outputs}=wl.io.state();
  return {finish:values.finish,scene:values.scene,outputs,
    active:q('[data-id=coatings] [aria-pressed=true]')?.dataset.id,
    ink:wl.io.imprint('ink'),same:window.sourceRun===q('[data-run=word]'),
    issues:wl.io.diagnose()};
}

// Inspect only the letter box. Ignore the controls and the metallic bead.
// Coverage is a contrast check against the original luminous strokes,
// not a substitute for human reading or an optical accuracy metric.
function mask(photo,base,[x,y,w,h]){
  const {width,height,rgba}=photo;
  const unit=.075*Math.min(width*w,height*h),cx=width*(x+w*.5),cy=height*(y+h*.5);
  let strokes=0,lit=0,changed=0,left=0,right=0;
  for(let j=Math.floor(cy-2.8*unit);j<cy+2.8*unit;j++){
    for(let i=Math.floor(cx-4.8*unit);i<cx+2.9*unit;i++){
      const k=(j*width+i)*4;
      const [r,g,b]=base.rgba.subarray(k,k+3);
      if(g<130||b<130||b<r+20)continue;
      strokes++;
      const [a,c,d]=rgba.subarray(k,k+3);
      if(a+c+d>240){
        lit++;
        if(i<cx-unit)left++;else right++;
      }
      if(Math.abs(a-r)+Math.abs(c-g)+Math.abs(d-b)>60)changed++;
    }
  }
  return {strokes,lit,changed,left,right};
}

test('same-tick optical finish changes preserve UP, the measured glyph, selected control, and both motions',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-coat-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1200,height:720,developer:false});
  t.after(()=>b.close());
  const file=join(ROOT,'examples/letter-laws/main.wl');
  const path=join(dir,'materials.html');
  const html=webPage(compile(file,{portable:true}));
  writeFileSync(path,html);
  const report={source:hash(readFileSync(file)),manualPage:hash(html),views:[]};
  for(const [width,height] of [[1200,720],[390,844]]){
    const p=await b.page('about:blank');
    try{
      await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native'});
      await p.ready(30000);
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      await p.ev('wl.step(25);wl.frame(0);window.sourceRun=document.querySelector("[data-run=word]");true');
      const sample=async(id,n)=>{
        const click=id?'document.querySelector("[data-id='+id+']").click();':'';
        // The selection buttons transition their background in CSS.
        // Check final colours without advancing the simulation clock.
        await p.ev(click+'wl.step('+n+');wl.frame(0);true');
        const s=await p.ev('Promise.allSettled(Array.from(document.querySelectorAll("[data-id=coatings] button")).flatMap(e=>e.getAnimations().map(a=>a.finished))).then('+capture+')');
        assert.deepEqual(s.issues,[]);
        assert.deepEqual([s.ink.owner,s.ink.run,s.ink.text,s.ink.points,s.ink.status],['source','word','UP',4608,1]);
        return s;
      };
      let base,original;
      const shots=[];
      for(const [index,id] of finishes.entries()){
        const s=await sample(id,0);
        assert.equal(s.active,id);
        assert.equal(s.finish,index);
        assert.equal(s.same,true);
        original??=s;
        assert.deepEqual(s.outputs,original.outputs);
        assert.deepEqual(s.ink,original.ink);
        await b.wait(125);
        const raw=await p.shot(),photo=png(raw);
        base??=photo;
        const result=mask(photo,base,s.ink.fit);
        shots.push({id,...result,png:hash(raw)});
        const info=JSON.stringify({width,height,id,result});
        assert.ok(result.strokes>500&&result.left>100&&result.right>100,info);
        assert.ok(result.lit>result.strokes*.50,info);
        if(index)assert.ok(result.changed>result.strokes*.5,info);
      }
      const launched=await sample('launch',36);
      assert.ok(launched.outputs.height>0&&launched.outputs.beadHeight<0);
      const returned=await sample(null,155);
      assert.equal(returned.outputs.spread,0);
      const free=await sample('drop',16);
      assert.equal(free.outputs.height,free.outputs.beadHeight);
      assert.ok(free.outputs.height<0);
      for(const s of [launched,returned,free])assert.equal(s.finish,3);
      assert.deepEqual([launched.scene,returned.scene,free.scene],[1,1,2]);
      assert.deepEqual(p.errors(),[]);
      report.views.push({width,height,shots});
      t.diagnostic(JSON.stringify({width,height,coverage:shots.map(s=>s.lit/s.strokes)}));
    }finally{await p.close();}
  }
  if(process.env.WL_LETTER_REPORT)writeFileSync(process.env.WL_LETTER_REPORT,JSON.stringify(report)+'\n');
});
