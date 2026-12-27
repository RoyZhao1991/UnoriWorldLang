import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';
import {cards} from './identity-direct-scenes.mjs';

// Record the actual pipeline and draw arguments without modifying the timed
// benchmark. Each page, including its instrumentation, is discarded at exit.
function trace(){
  const pass=GPURenderPassEncoder.prototype;
  const set=pass.setPipeline,draw=pass.drawIndexed,labels=new WeakMap();
  window.draws=[];
  pass.setPipeline=function(pipeline){
    labels.set(this,pipeline.label);
    return set.call(this,pipeline);
  };
  pass.drawIndexed=function(...args){
    window.draws.push([labels.get(this),...args]);
    return draw.apply(this,args);
  };
}

test('direct identity matches indexed RGBA and uses the certified pipeline for every batch',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-direct-index-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const browser=await launch({width:320,height:192});
  t.after(()=>browser.close());
  const reference=[],commands=[];
  // Interpolation, CPU culling, material numbers expected in draw order.
  const samples=[[0,1,[0,1]],[0.24,1,[0,1]],[0.45,1,[1]],[0.45,0,[0,1]],
    [0.45,1,[1]],[0.75,1,[0]],[0.95,1,[]],[0.17,1,[0,1]]];
  for(const reorder of [false,true])for(const identityDirect of [false,true]){
    const c=compile(mem,{...src(cards(reorder)),portable:true,identityDirect});
    const file=join(dir,'cards-'+reorder+'-'+identityDirect+'.html');
    writeFileSync(file,webPage(c));
    const page=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x192');
    try{
      await page.ready();
      await page.settle();
      await page.ev('('+trace+')()');
      for(const [i,[a,cull,materials]] of samples.entries()){
        const tag='reorder='+reorder+' identity='+identityDirect+' sample='+i;
        await page.ev('wl.opts({cull:'+cull+'})');
        const rgba=await page.pixels(a);
        const fast=identityDirect && !reorder && materials.length===2;
        const draws=await page.ev('window.draws.splice(0)');
        const expected=materials.map((id,k)=>[
          fast?c.meta.materials[id].entry.identity:'',36,2,2*k
        ]);
        assert.deepEqual(draws.map(([label,n,count,,,first])=>[label,n,count,first]),expected,tag);
        const args=draws.map(d=>d.slice(1));
        if(!reorder&&!identityDirect)commands.push(args);
        else assert.deepEqual(args,commands[i],tag);
        assert.equal(rgba.length,320*192*4);
        assert.equal(rgba.some((v,j)=>j%4!==3&&v>0),!!materials.length,tag);
        if(!reorder&&!identityDirect)reference.push(rgba);
        else assert.ok(rgba.equals(reference[i]),'RGBA mismatch '+tag);
      }
      assert.deepEqual(await page.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
      assert.deepEqual(page.errors(),[]);
    }finally{await page.close();}
  }
  assert.ok(!reference[0].equals(reference[1]),'uniform change must move pixels');
  assert.ok(reference[2].equals(reference[3]),'frustum culling must preserve pixels');
});
