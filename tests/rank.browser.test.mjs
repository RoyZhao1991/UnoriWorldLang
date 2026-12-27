import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT,build} from './util.mjs';
import {launch,diff} from './browser.mjs';

async function harness(t){
  const dir=mkdtempSync(join(tmpdir(),'wl-order-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:180,developer:false});
  t.after(()=>b.close());
  let k=0;
  return async (code,run,release=false)=>{
    const file=join(dir,'case'+(k++)+'.html'),opts={portable:true,release};
    const c=typeof code==='number'?compile(join(ROOT,'acceptance/01/01.0'+code+'.wl'),opts):build(code,opts);
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href+(release?'?size=320x180':'?manual=1&size=320x180'));
    try{
      await p.ready();
      const read=name=>p.ev(`wl.world.compute.read("${name}").then(a=>Array.from(a))`);
      await run(p,read);
      assert.deepEqual(p.errors(),[]);
    }catch(e){console.error(p.errors().slice(0,2));throw e;}
    finally{await p.close();}
  };
}

test('01.06 GPU sphere query, stable permutation, filter and visualization run as an offline WL program',async t=>{
  const check=await harness(t);
  for(const release of [false,true])await check(6,async(p,read)=>{
    const before=await p.ev('wl.world.compute.stats.downloaded');
    assert.equal(before,0);
    for(const centre of [[0,0,0,3.5],[1,2,-3,2],[0,0,0,0],[1,0,1,-1],[0,0,0,20]]){
      const step=await p.ev('wl.io.write({centre:'+JSON.stringify(centre)+'});wl.world.compute.stats.sortPasses');
      if(release)assert.ok(await p.until('wl.world.compute.stats.sortPasses>='+ (step+20)));
      else await p.ev('wl.step(1);wl.frame(0);true');
      const want=Array.from({length:1331},(_,i)=>({i,k:(i%11-5-centre[0])**2+(Math.floor(i/11)%11-5-centre[1])**2+(Math.floor(i/121)-5-centre[2])**2}))
        .filter(({k})=>centre[3]>=0&&k<=centre[3]**2).sort((a,b)=>a.k-b.k).map(o=>o.i);
      const got=await read('hits');
      assert.deepEqual(got.slice(0,want.length),want);
      assert.ok(got.slice(want.length).every(x=>x===-1));
    }
  },release);
});

test('rank handles vector components, descending stable ties, repeated slot changes and padding',async t=>{
  const check=await harness(t);
  for(const n of [1,33,256,257,513,8193])await check(`
    storage keys:[vec2;${n}]
    storage ids:[i32;${n}]
    compute populate(i,t) tick -> keys {return vec2(f32(i),f32((i*13+t)%31-15))}
    compute rankByY tick -> ids = argsort(keys.y,descending)`,async(p,read)=>{
    for(let tick=0;tick<3;tick++){
      await p.ev('wl.step(1);true');
      const wanted=Array.from({length:n},(_,i)=>i).sort((a,b)=>(b*13+tick)%31-(a*13+tick)%31);
      assert.deepEqual(await read('ids'),wanted);
    }
  });
});

test('01.01–03 and 01.07 source-only programs initialize, order steps, preserve old inputs and display live storage',async t=>{
  const check=await harness(t);
  await check(1,async(p,read)=>{
    const a=await read('temperature');assert.equal(a.length,1024);
    assert.equal(a[0],0);assert.equal(a.at(-1),1);
  });
  await check(2,async(p,read)=>{
    await p.ev('wl.step(3);wl.frame(0);true');
    assert.deepEqual(await read('live'),Array.from({length:257},(_,i)=>2*((i+3)%257)+1));
  });
  await check(3,async(p,read)=>{
    await p.ev('wl.step(5);true');
    assert.deepEqual(await read('cells'),Array.from({length:1025},(_,i)=>[(i+1020)%1025,5]).flat());
  });
  await check(7,async p=>{
    await p.ev('wl.step(1);true');const a=await p.pixels();
    await p.ev('wl.step(17);true');const b=await p.pixels();
    assert.ok(diff(a,b).pctOver16>20);
    assert.equal(await p.ev('wl.world.compute.stats.downloaded'),0);
  });
});
