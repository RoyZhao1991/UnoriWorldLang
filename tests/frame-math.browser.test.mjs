import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync,rmSync,mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {build} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';

// A ten-bin histogram for 131 readings, plus a separately advancing clock.
// A manual producer and the external sort API can replace a derived value.
const source=`
storage measurements:[i32;131]
storage bins:[i32;131]
storage counts:[i32;67]
storage order:[i32;131]
storage pulse:[i32;67]
compute fill(i) start -> measurements{return 130-i}
fn bucket(i:i32)->i32{return measurements[i]%10}
compute bucketOf(i) frame -> bins{return bucket(i)}
compute histogram(i) frame -> counts{
  var n=0
  for k in 0..131 {if bins[k]==i {n+=1}}
  return n
}
compute ordinal(i) frame -> order{return 130-i}
compute animate(i,step) frame -> pulse{return i+step}
compute overwrite(i) manual -> bins{return 9}
`;

async function exercise(){
  const g=wl.world.compute;
  const read=async name=>[...await g.read(name)];
  const output=[];
  async function frame(){
    const n=g.stats.dispatches;
    g.frame(.125);
    output.push({jobs:g.stats.dispatches-n,bins:await read('bins'),counts:await read('counts'),
      order:await read('order'),pulse:await read('pulse')});
  }
  // The host already submitted the initial frame. Normalize startup by
  // explicitly invalidating both the root and an independent result.
  g.write('measurements',[130],0);g.write('order',[0],0);
  await frame();await frame();
  const saved=await g.snapshot();
  g.write('measurements',[7],0);await frame();
  g.run('overwrite');await frame();
  g.sort('measurements','order');await frame();
  g.sort('order','bins');await frame();
  g.restore(saved);await frame();await frame();
  return output;
}

test('retained frame mathematics survives sort, external writes, timed peers and restore',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-frame-math-'));
  const browser=await launch({width:320,height:180,developer:false});
  try{
    let baseline;
    for(const release of [false,true])for(const frameReuse of [false,true]){
      const c=build(source,{portable:true,frameReuse,release});
      assert.deepEqual(c.meta.frameReuse,frameReuse?[1,2,3]:undefined);
      const path=join(dir,'case-'+release+'-'+frameReuse+'.html');
      writeFileSync(path,webPage(c));
      const page=await browser.page(pathToFileURL(path).href+'?manual=1&size=320x180');
      try{
        await page.ready();
        const actual=await page.ev('('+exercise+')()');
        assert.deepEqual(page.errors(),[]);
        assert.deepEqual(actual.map(x=>x.jobs),frameReuse?[4,1,3,3,2,3,4,1]:Array(8).fill(4));
        const values=actual.map(({jobs,...rest})=>rest);
        baseline??=values;
        assert.deepEqual(values,baseline);
        const order=Array.from({length:131},(_,i)=>130-i);
        for(const [i,row] of values.entries()){
          const bins=order.map(n=>n%10);
          if(i>=2&&i<6)bins[0]=7;
          assert.deepEqual(row.bins,bins);
          assert.deepEqual(row.order,order);
          assert.deepEqual(row.counts,Array.from({length:67},(_,b)=>bins.filter(x=>x===b).length));
          assert.equal(row.pulse[0]-values[0].pulse[0],[0,1,2,3,4,5,2,3][i]);
        }
      }finally{await page.close();}
    }
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
});

const changing=`
storage meters:[vec2;1021]
storage baseline:[f32;1]
storage adjusted:[vec2;1021]
storage tracked:[i32;1021]
storage absolute:[i32;1021]
storage opaque:[i32;1021]
fn other(j:i32)->f32{return meters[(j+64)%1021].y}
compute scale(i) frame -> adjusted {
  let v=meters[i]
  return v+vec2(baseline[0],0.5)
}
compute channel(i) frame -> tracked {return bits(adjusted[i].x)}
compute indexValue(i) frame -> absolute {return tracked[i]+i}
compute shifted(i) frame -> opaque {return bits(other(i)+meters[i].y)}
`;

async function changes(){
  const g=wl.world.compute,trace=[];
  async function step(){
    g.frame(.1);
    const all=[];
    for(const name of ['meters','adjusted','tracked','absolute','opaque']){
      const v=await g.read(name);
      all.push([...new Uint32Array(v.buffer,v.byteOffset,v.length)]);
    }
    trace.push(all);
  }
  const set=(i,x)=>g.write('meters',[x,-x],i);
  set(0,1);set(1020,2);await step();
  const saved=await g.snapshot();
  for(const i of [191,192,64,511,981,1020]){
    set(i,i+2);await step();
  }
  set(128,16);set(346,64);await step();
  g.write('baseline',[16]);set(128,32);await step();
  g.restore(saved);set(940,3);await step();
  g.write('adjusted',[17,18],2);await step();
  g.buffer('meters');set(704,17);await step();
  return trace;
}

test('sliced frame work keeps vector strides, helper reads, absolute indices and partial tails exact',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-slices-'));
  const browser=await launch({width:320,height:180,developer:false});
  try{
    let reference;
    for(const release of [false,true])for(const frameRanges of [false,true]){
      const c=build(changing,{frameRanges,portable:true,release});
      assert.deepEqual(c.meta.frameRanges,frameRanges?{
        0:{inputs:[0],relative:true},1:{inputs:[0],relative:true},2:{inputs:[0],relative:false}
      }:undefined);
      const path=join(dir,'test-'+release+'-'+frameRanges+'.html');
      writeFileSync(path,webPage(c));
      const page=await browser.page(pathToFileURL(path).href+'?manual=1&size=320x180');
      try{
        await page.ready();
        const actual=await page.ev('('+changes+')()');
        assert.deepEqual(page.errors(),[]);
        assert.equal(actual.length,12);
        reference??=actual;
        assert.deepEqual(actual,reference);
        for(const [,adjusted,tracked,absolute] of actual)for(let i=0;i<1021;i++){
          assert.equal(tracked[i],adjusted[2*i]);
          assert.equal(absolute[i],(tracked[i]+i)>>>0);
        }
      }finally{await page.close();}
    }
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
});
