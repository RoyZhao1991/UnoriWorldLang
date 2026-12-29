import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';

// A pure SVG program. Changing the requested layout does not need a
// glyph, a text fragment, a field, a canvas measurement or a GPU.
const input=`input alternate=false with {label:"Portrait"}
presentation {
  autoplay:true,theme:"dark"
  chapters:[{id:"test",layout:"feature",title:"Clear space",nodes:[
    {id:"legend",kind:"text",text:"The graph fits between this column and the edge."},
    {id:"pick",kind:"control",control:"alternate"}
  ]}]
}
on view(_alpha){
  let box=if alternate {layout_fit(0.75)} else {layout_fit(1.5)}
  let p=box.xy*hud_size()
  let extent=box.zw*hud_size()
  if box.w>0.0{
    rect(p,extent,vec4(#446677,1.0))
    for i in 0..8{
      let u=f32(i)/8.0
      line(p+vec2(u*extent.x,extent.y),p+vec2(u*extent.x,extent.y*u*u),1.0,vec4(#61dbc8,1.0))
    }
  }
}`;
function read(){
  function bounds(node){
    const {x,y,width,height}=node.getBoundingClientRect();
    return {x,y,w:width,h:height};
  }
  return {box:bounds(document.querySelector('#hud rect')),
    blocks:[...document.querySelectorAll('.intro,[data-id=legend],[data-id=pick],.nav')].map(bounds),
    issues:wl.io.diagnose(),alternate:wl.io.state().values.alternate,
    imprints:typeof wl.io.imprint,debug:!!wl.prog};
}
test('layout_fit · standalone SVG in two orientations, no glyph binding or WebGPU',async t=>{
  const d=mkdtempSync(join(tmpdir(),'wl-fit-'));
  t.after(()=>rmSync(d,{force:true,recursive:true}));
  const b=await launch({width:1130,height:680,developer:false});
  t.after(()=>b.close());
  for(const release of [false,true]){
    const file=join(d,'space-'+release+'.html');
    const c=compile(mem,{...src(input),release,portable:true});
    assert.deepEqual(c.diags.json(),[]);
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href);
    try{
      await p.ready();
      await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
      for(const [width,height] of [[1130,680],[420,900],[1280,768]]){
        await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
        for(const alternate of [false,true]){
          await p.ev('(()=>{const c=document.getElementById("field-pick");if(c.checked!=='+alternate+')c.click()})()');
          const ratio=alternate?.75:1.5;
          assert.ok(await p.until('(()=>{const r=document.querySelector("#hud rect")?.getBoundingClientRect();return innerWidth==='+width+'&&r?.height>0&&Math.abs(r.width/r.height-'+ratio+')<.001})()',4500));
          await b.wait(75);
          const r=await p.ev('('+read+')()');
          const {x,y,w,h}=r.box;
          assert.deepEqual(r.issues,[]);
          assert.equal(r.imprints,'undefined');
          assert.equal(r.debug,!release);
          assert.equal(r.alternate,alternate);
          assert.ok(x>=-.05&&y>=-.05&&x+w<=width+.05&&y+h<=height+.05);
          assert.ok(w>50&&h>50&&Math.abs(w/h-ratio)<.001);
          for(const block of r.blocks)if(block.w&&block.h){
            assert.ok(x+w<=block.x+.1||x>=block.x+block.w-.1||y+h<=block.y+.1||y>=block.y+block.h-.1,JSON.stringify(r));
          }
        }
      }
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
});
