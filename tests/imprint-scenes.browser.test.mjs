import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';

test('text without a chart loses its geometry on chapter exit and rebuilds on return',async t=>{
  const code=`
imprint heading[512] from "copy.free"
presentation {
  version:1, autoplay:false, chapters:[
    {id:"a",title:"实验室",duration:10,layout:"feature",nodes:[
      {kind:"text",id:"copy",rich:[{text:"研究 "},{id:"free",text:"光谱 Á"}]}]},
    {id:"b",title:"数据",duration:10,nodes:[{kind:"text",id:"other",text:"另一章"}]}
  ]
}
on view(_a){let _pos=heading[0]}
`;
  const dir=mkdtempSync(join(tmpdir(),'wl-text-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const output=join(dir,'text.html');
  const c=compile(mem,{...src(code),portable:true});
  assert.deepEqual(c.diags.json(),[]);
  writeFileSync(output,webPage(c));
  const browser=await launch({width:1120,height:630,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page(pathToFileURL(output).href+'?manual=1');
  try{
    await p.ready(30000);
    const first=await p.ev(`window.turn=key=>{
      const {generation,branch,revision}=wl.io.state();
      const r=wl.io.command({id:'c-'+revision,source:'user',generation,revision,branch,expires:Date.now()+20000,action:'jump',key});
      if(r.status!=='applied')throw Error(r.reason);
      wl.step(1);wl.frame(0);
      return wl.io.imprint('heading');
    };
    window.points=()=>{const b=wl.prog.meta.imprints[0],p=b.addresses.points/4;
      return Array.from(wl.prog.f32.subarray(p,p+b.count*4))};
    window.before=points();
    wl.io.imprint('heading')`);
    assert.equal(first.status,1);
    assert.equal(first.clusters,4);
    assert.equal(first.chart,null);
    assert.equal(first.selected,false);
    assert.deepEqual(first.target,[0,0,0,0]);
    assert.ok(await p.ev('before.some(x=>x!==0)'));
    const second=await p.ev('turn("b")');
    assert.equal(second.status,0);
    assert.deepEqual(second.box,[0,0,0,0]);
    assert.ok(await p.ev('points().every(n=>n===0)'));
    const again=await p.ev('turn("a")');
    assert.equal(again.status,1);
    assert.equal(again.text,first.text);
    assert.ok(await p.ev('points().every((n,i)=>n===before[i])'));
    assert.deepEqual(p.errors(),[]);
  }finally{await p.close();}
});
