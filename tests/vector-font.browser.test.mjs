import assert from 'node:assert/strict';
import test from 'node:test';
import {withManualPage} from '../src/chrome.mjs';
import {compile} from '../src/compile.mjs';
import {png} from '../src/image.mjs';
import {webPage} from '../src/web.mjs';
import {pack} from './scene-routing/maps.mjs';
import {root,options,face,linked,title} from './vector-font.mjs';

async function labels(p,variant){
  await p.cdp('DOM.enable');
  await p.cdp('CSS.enable');
  const {root:{nodeId}}=await p.cdp('DOM.getDocument');
  const {nodeId:id}=await p.cdp('DOM.querySelector',{nodeId,selector:'#hud text'});
  const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId:id});
  assert.equal(await p.ev('document.querySelector("#hud text").textContent'),title);
  if(variant){
    assert.equal(fonts.length,1);
    assert.equal(fonts[0].postScriptName,'UnoriSans02-'+variant);
    assert.equal(fonts[0].isCustomFont,true);
    assert.equal(fonts[0].glyphCount,title.length);
  }else assert.ok(fonts.every(f=>!f.isCustomFont));
}

test('composited SVG matches an independently registered Unori font in both builds',async t=>{
  for(const release of [false,true]){
    const html=webPage(compile(root,{...options(),release}));
    await withManualPage(html,async p=>{
      await labels(p,'B');
      const pixels=async()=>new Uint32Array(png(await p.shot()).rgba.buffer);
      const initial=await pixels();
      for(const id of ['B','C']){
        const url='data:font/woff2;base64,'+face(id).toString('base64');
        await p.ev(`(async()=>{
          const ref=new FontFace('ref${id}','url(${url})',{weight:'500'});
          document.fonts.add(await ref.load());
          document.querySelector('#hud').style.fontFamily='ref${id}';
          await document.fonts.ready;
        })()`);
        await labels(p,id);
        const reference=await pixels();
        assert.equal(initial.length,reference.length);
        let different=0;
        for(let i=0;i<reference.length;i++)if(initial[i]!==reference[i])different++;
        t.diagnostic(JSON.stringify({release,id,different}));
        if(id==='B')assert.equal(different,0);
        else assert.ok(different>200);
      }
    });
  }
});

async function select(p,code){
  await p.key(code,true);await p.key(code,false);
  return p.ev('(async()=>{await wl.step(1);wl.frame(0);await wl.scenes.settled();await document.fonts.ready;return wl.scenes.report()})()');
}
async function check(p,id){
  await labels(p,id);
  assert.equal(await p.ev('Array.from(document.fonts).filter(f=>f.family.startsWith("wl-")).length'),id?1:0);
}
test('linked worlds publish a face with its canvas and detach inactive faces',async()=>{
  for(const [first,second] of [['B','C'],['B',null],[null,'C'],['B','B']]){
    const {html,pages}=pack(linked({first,second}),true);
    await withManualPage(html,async p=>{
      await check(p,first);
      assert.equal((await select(p,'Digit1')).current,1);
      await check(p,second??first);
      assert.equal((await select(p,'Digit0')).current,0);
      await check(p,first);
    },{chunks:pages});
  }
});

test('a font rejected by the native decoder leaves the current world and its inputs intact',async()=>{
  const bad=Buffer.alloc(50);
  bad.write('wOF2');bad.writeUInt32BE(bad.length,8);bad.writeUInt16BE(1,12);
  const c=linked({readAsset:file=>file.endsWith('C.woff2')?bad:face('B')});
  assert.notEqual(c.report.vectorFonts[1].status,'known');
  await withManualPage(webPage(c),async p=>{
    await check(p,'B');
    await p.ev('window.previousCanvas=document.querySelector("canvas")');
    const failed=await select(p,'Digit1');
    assert.equal(failed.lastError?.code,'E_FONT');
    assert.equal(failed.current,0);
    assert.ok(await p.ev('previousCanvas===document.querySelector("canvas")'));
    await check(p,'B');
    await select(p,'Space');
    assert.equal(await p.ev('wl.io.read().localKeys'),1);
  });
});
