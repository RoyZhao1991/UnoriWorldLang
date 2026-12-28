import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {separateRecords} from '../src/compile.mjs';
import {launch} from './browser.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const scene=`
storage cells:[i32;259]
storage out:[i32;259]
storage viewbuf:[i32;259]
fn work(x:i32)->i32{var s=x;for k in 0..4{for j in 0..2{s+=k*j}};return s}
fn record(x:i32,y:i32)->i32{return 2*x-y}
compute seed(i) start -> cells {return record(work(i/3),i%3)}
compute evolve(i,step,dt) tick -> cells {
  let lane=i%5
  let key=i/5
  let previous=cells[i]
  let value=work(cells[key]+step+i32(8.0*dt))
  return record(value+previous,lane)
}
compute check(i) tick -> out {return cells[258-i]}
compute show(i) frame -> viewbuf {return work(out[i/7])+cells[i]}
compute combine(i) manual -> out {return work(viewbuf[i/6]+cells[i/9])+out[i]}
`;

async function exercise(){
  const w=wl.world,g=w.compute;
  const data=async name=>[...await g.read(name)];
  const initial=await data('cells');
  g.tick(.25);
  const snapshot=await w.snapshot();
  async function sequence(){
    g.tick(.5);g.frame(.125);g.run('combine');
    return [await data('cells'),await data('out'),await data('viewbuf')];
  }
  const first=await sequence();
  g.write('cells',[-5],0);g.tick(.75);
  w.restore(snapshot);
  const replay=await sequence();
  return {initial,first,replay};
}

test('partial blocks preserve clocks, self reads, dependent stages and rewind on WebGPU',async()=>{
  const pages={};
  for(const release of [false,true])for(const scalar of [false,true]){
    const b=build(scene,{release,portable:true,[separateRecords]:scalar});
    assert.deepEqual(b.diags.json(),[]);
    assert.deepEqual(b.meta.compute.jobs.map(j=>j.records??1),scalar?[1,1,1,1,1]:[3,5,1,7,3]);
    pages['test'+release+scalar]=webPage(b);
  }
  const div=(i,n)=>Math.floor(i/n);
  const initial=Array.from({length:259},(_,i)=>2*(div(i,3)+6)-i%3);
  const tick=(a,k,dt)=>a.map((x,i)=>2*(a[div(i,5)]+k+8*dt+6+x)-i%5);
  const cells=tick(tick(initial,0,.25),1,.5);
  const out=cells.toReversed();
  const view=cells.map((x,i)=>x+out[div(i,7)]+6);
  const combined=out.map((x,i)=>view[div(i,6)]+cells[div(i,9)]+6+x);
  const browser=await launch({width:320,height:180,developer:false});
  const dir=mkdtempSync(join(tmpdir(),'wl-records-'));
  try{
    for(const [id,page] of Object.entries(pages)){
      const path=join(dir,id+'.html');
      writeFileSync(path,page);
      const p=await browser.page(pathToFileURL(path).href+'?manual=1&size=320x180');
      await p.ready();
      const result=await p.ev('('+exercise+')()');
      assert.deepEqual(p.errors(),[]);
      await p.close();
      assert.deepEqual(result.initial,initial,id);
      assert.deepEqual(result.first,[cells,combined,view],id);
      assert.deepEqual(result.replay,result.first,id);
    }
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
});
