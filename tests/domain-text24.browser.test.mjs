import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {pngFixture} from './png-fixture.mjs';

test('caption bindings keep the input element and resolve only declared metadata on controls, sources and image alternatives',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-caption-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:1280,height:720,developer:false});
  t.after(()=>b.close());
  for(const release of [false,true]){
    const text=`input rate=0.3 with {min:0.1,max:0.9,step:0.2,unit:" kW",label:"能耗"}
@choices("白天","夜间") @keys("KeyM") output shift=0
presentation {autoplay:false,chapters:[{id:"meter",title:"步长 {values.rate.step}",nodes:[
  {id:"dial",kind:"control",control:"rate",label:"{outputs.shift.label} {values.rate.label} {values.rate.max}{values.rate.unit}"},
  {id:"source",kind:"source",label:"{raw} / {outputs.shift.label}",text:"初始 {values.rate.initial}"},
  {id:"art",kind:"image",label:"{outputs.shift.label} / {outputs.shift.count}",src:"line.png"}
]}]}`;
    const readAsset=()=>pngFixture(1,1,4,8,[0,10,20,30,255]);
    const c=compile(mem,{...src(text),portable:true,release,readAsset});
    const file=join(dir,'run-'+release+'.html');
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href);
    try{
      await p.ready(20000);
      await p.ev('window.savedInput=document.getElementById("field-dial");true');
      for(const shift of ['白天','夜间','白天']){
        assert.ok(await p.until('wl.io.state().outputs.shift==='+Number(shift==='夜间'),2000));
        assert.deepEqual(await p.ev(`[
          savedInput===document.getElementById('field-dial'),
          document.querySelector('h1').textContent,
          savedInput.labels[0].textContent,
          document.querySelector('[data-id=source] strong').textContent,
          document.querySelector('[data-id=source] .note').textContent,
          document.querySelector('[data-id=art] img').alt]`),
          [true,'步长 0.2',shift+' 能耗 0.9 kW','{raw} / '+shift,'初始 0.3',shift+' / 2']);
        await p.key('KeyM',true);await p.key('KeyM',false);
      }
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
});
