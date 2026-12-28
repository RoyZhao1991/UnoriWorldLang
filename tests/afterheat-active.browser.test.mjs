// Manual clock. Compare both the WebGPU scene bytes and the actual SVG
// history, typography and callout placement at the same accepted steps.
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';
import {launch} from './browser.mjs';

function sample(){
  const ui=wl.io,s=ui.state(),o=s.outputs;
  const root=id=>document.querySelector('[data-id="'+id+'"]');
  const nodes=['trace','caption','hotTag','coldTag'].map(root);
  const group=nodes[0].querySelector('[data-key="ago4"]');
  const bindings=wl.prog.meta.presentation.chapters[0].nodes.find(n=>n.id==='trace').rows;
  const temperatures=bindings.map(row=>['hot','cold'].map(k=>row[k].slice(1,-1).split('.').reduce((v,path)=>v[path],s)));
  const chart=ui.chart('trace');
  globalThis.handles??=[...nodes,group];
  return {ticks:o.ticks,status:o.status,angle:o.angle,area:o.area,flow:o.flow,
    hot:o.hot,cold:o.cold,selected:s.selected,temperatures,points:chart.points,
    caption:nodes[1].textContent,issues:ui.diagnose(),stable:[...nodes,group].every((v,i)=>v===handles[i]),
    tags:['hotTag','coldTag'].map(ui.callout),pins:[o.hotPin,o.coldPin],
    count:['hot','cold'].map(k=>nodes[0].querySelectorAll('[data-series='+k+'][data-mark=mark]').length)};
}

test('afterheat: retained history matches live scene, selected marks and callouts',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-afterheat-active-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const browser=await launch({width:1280,height:720,developer:false});
  t.after(()=>browser.close());
  let adapter;
  async function run(name){
    const c=compile(join(ROOT,'examples',name,'main.wl'),{portable:true});
    const file=join(dir,name+'.html');
    writeFileSync(file,webPage(c));
    const p=await browser.page(pathToFileURL(file).href+'?manual=1&quality=native');
    try{
      await p.ready(45000);
      await p.settle();
      const info=await p.ev('({...wl.renderer.info,userAgent:navigator.userAgent})');
      assert.equal(info.fallback,false);
      if(adapter)assert.deepEqual(info,adapter);
      adapter=info;
      await p.ev('document.fonts.ready.then(()=>true)');
      const results=[];
      async function draw(steps=0,ui=''){
        await p.ev(ui+';wl.step('+steps+');wl.frame(0);true');
        await p.ev('new Promise(r=>requestAnimationFrame(()=>{wl.frame(0);r(true)}))');
        const rgba=digest(await p.pixels());
        const s=await p.ev('('+sample+')()');
        assert.equal(s.status,0);
        assert.deepEqual(s.issues,[]);
        assert.equal(s.stable,true);
        assert.deepEqual(s.count,[9,9]);
        assert.equal(s.points.length,9);
        assert.ok(s.caption.includes(s.area.toFixed(2)+' cm²')&&s.caption.includes(s.flow.toFixed(2)+' W'));
        for(const [i,point] of s.points.entries()){
          assert.equal(point.key,i===8?'now':'ago'+(8-i));
          assert.deepEqual(point.values.map(Number),s.temperatures[i]);
          assert.deepEqual(point.text,s.temperatures[i].map(n=>n.toFixed(1)));
        }
        assert.deepEqual(s.temperatures[8],[s.hot,s.cold]);
        for(const [i,tag] of s.tags.entries()){
          assert.equal(tag.status,'placed');
          assert.deepEqual(tag.at,s.pins[i]);
          assert.ok(tag.text.includes(s.points[8].text[i]+' °C'));
        }
        results.push({rgba,...s});
        return s;
      }
      const click=id=>'document.querySelector("#field-'+id+'").click()';
      const hot=await draw(300);
      const after=await draw(120,click('power'));
      assert.ok(after.hot<hot.hot&&after.cold>hot.cold);
      const selected=await draw(68,'document.querySelector("[data-id=trace] [data-key=ago4]").dispatchEvent(new MouseEvent("click",{bubbles:true}))');
      assert.equal(selected.selected,'ago4');
      const lifted=await draw(37,click('lift'));
      assert.equal(lifted.area,0);
      await p.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:false,deviceScaleFactor:1});
      assert.ok(await p.until('Math.abs(wl.io.state().values.aspect-390/844)<1e-6'));
      const contact=await draw(88,click('lift'));
      assert.ok(contact.area>0);
      assert.equal(contact.selected,'ago4');
      const cut=await draw(14,click('cut'));
      assert.equal(Math.abs(cut.flow),0);
      const paused=await draw(70,'document.querySelector("#story .nav button.resume").click()');
      assert.equal(paused.ticks,cut.ticks);
      assert.deepEqual(paused.points,cut.points);
      assert.equal(paused.selected,'ago4');
      const moving=await draw(181,'document.querySelector("#story .nav button.resume").click();'+click('cut'));
      assert.ok(moving.ticks>paused.ticks);
      assert.equal(moving.selected,'ago4');
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
      assert.deepEqual(p.errors(),[]);
      return results;
    }finally{await p.close();}
  }
  const original=await run('thermal-history'),next=await run('afterheat-active');
  assert.deepEqual(next,original);
  t.diagnostic(JSON.stringify({adapter,frames:next.length,last:next.at(-1).ticks,
    scene:next.map(({ticks,rgba,selected})=>({ticks,rgba,selected})),trace:digest(JSON.stringify(next))}));
});
