// Release pages. Only real key input, public output ports and screenshots.
// Neither inspector commands nor a JavaScript lineage API drive the programs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {png} from '../src/image.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {launch,diff,stats} from './browser.mjs';

test('05.02/05/07 three chapters, dynamic multi-source tracing and replay in offline WL releases',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-lineage-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:960,height:540,developer:false});
  t.after(()=>b.close());
  async function run(stem,check){
    const c=compile(join(ROOT,'acceptance','05',stem+'.wl'),{portable:true,release:true});
    assert.equal(c.meta.universe,undefined);
    const file=join(dir,stem+'.html');
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href);
    try{
      await p.ready();
      async function sample(key,expected){
        if(key){await p.key(key,true);await p.key(key,false);}
        const condition=Object.entries(expected).map(([k,v])=>'wl.io.read().'+k+'==='+JSON.stringify(v)).join('&&');
        assert.ok(await p.until(condition),stem+' '+key+' '+JSON.stringify(await p.ev('wl.io.read()')));
        const state=await p.ev('wl.io.read()');
        assert.equal(state.ok,true);
        for(const [k,v] of Object.entries(expected))assert.equal(state[k],v);
        const img=png(await p.shot());
        assert.deepEqual([img.width,img.height],[960,540]);
        assert.ok(stats(img.rgba).std>5,'nonblank '+stem);
        t.diagnostic(JSON.stringify({stem,key,state}));
        return img.rgba;
      }
      await check(sample);
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }
  const same=(one,two)=>assert.equal(diff(one,two).max,0,'replayed RGB');
  const distinct=(one,two)=>assert.ok(diff(one,two).pctOver16>1,'different representations');
  await run('05.02',async sample=>{
    const show=(key,chapter)=>sample(key,{chapter,active:804});
    const first=await show('',1);
    const second=await show('ArrowRight',2);
    const third=await show('ArrowRight',3);
    distinct(first,second);distinct(second,third);distinct(first,third);
    same(second,await show('ArrowLeft',2));
    same(first,await show('KeyR',1));
    same(second,await show('ArrowRight',2));
  });
  await run('05.05',sample=>sample('',{path:123,depth:4}));
  await run('05.07',sample=>sample('',{sources:6,sum:21}));
  await run('trace',async sample=>{
    const a={target:10,source:10,path:0,total:4,scene:1,row:11};
    const left={...a,target:50,total:35,path:13};
    const right={...left,source:20,path:23,scene:2,row:30};
    const initial=await sample('',a);
    const merged=await sample('Space',left);
    const other=await sample('ArrowRight',right);
    distinct(initial,merged);distinct(merged,other);
    same(merged,await sample('ArrowLeft',left));
    same(initial,await sample('KeyR',a));
    same(merged,await sample('Space',left));
  });
});
