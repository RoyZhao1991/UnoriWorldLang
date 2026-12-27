import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-label.wl',import.meta.url);
const key=async(p,code)=>{await p.key(code,true);await p.key(code,false);};
const digest=a=>createHash('sha256').update(a).digest('hex');

// Both the ink and the underlying paper are procedural at the hit UV.
// Unfolding across z=0 reverses screen X. Include every title, caption
// and stamp pixel plus a border that should be unaffected by the text.
const roi=[22,32,128,94];
function compare(a,b){
  const [x0,y0,x1,y1]=roi;
  let n=0,max=0,sum=0,codes=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)for(let c=0;c<3;c++){
    const row=(y-y0)*(x1-x0);
    const err=Math.abs(a.hdr[(row+x-x0)*3+c]-b.hdr[(row+x1-1-x)*3+c]);
    const code=Math.abs(a.rgba[4*(320*y+x)+c]-b.rgba[4*(320*y+319-x)+c]);
    sum+=err;max=Math.max(max,err);codes=Math.max(codes,code);n++;
  }
  return {n,max,mean:sum/n,codes};
}

function ink(visible,hidden){
  const counts=[0,0,0,0,0];
  for(let y=0;y<180;y++)for(let x=0;x<320;x++){
    const i=4*(y*320+x);
    const d=Math.max(...[0,1,2].map(c=>Math.abs(visible[i+c]-hidden[i+c])));
    if(d>4){
      const [x0,y0,x1,y1]=roi;
      const inBox=x>=x0&&x<x1&&y>=y0&&y<y1;
      counts[!inBox?4:x>=113?3:y>=81?2:x<69?0:1]++;
    }
  }
  return counts;
}

test('07.03 reflected label runs match an unfolded primary view at two mip levels',async t=>{
  const run=await harness(t);
  const source=readFileSync(file,'utf8');
  const baseline=[];
  // The standard main view can use RG11B10F. The layered transport
  // variant always keeps RGBA16F for the direct view as well.
  for(const layered of [false,true]){
    const scene=layered?{source:source.replace('rayMaterials:true,','rayMaterials:true,reflectionLayers:1,')}:file;
    await run(scene,async p=>{
      const [x0,y0,x1,y1]=roi;
      const other=[320-x1,y0,320-x0,y1];
      const tap=async code=>{await key(p,code);await p.ev('wl.step(1)');};
      await tap('Space');
      const paper=await p.pixels();
      await tap('Space');
      const start=await p.pixels(),hashes=new Set();
      for(const lod of [0,2.5]){
        for(let index=0;index<3;index++){
          const a=await linearFrame(p,roi);
          await tap('KeyD');
          const b=await linearFrame(p,other);
          await tap('KeyD');
          const result=compare(a,b),counts=ink(a.rgba,paper),hash=digest(a.rgba);
          t.diagnostic(JSON.stringify({layered,index,lod,hash,counts,...result}));
          assert.ok(counts[0]>100&&counts[1]>100&&counts[2]>20&&counts[3]>10&&counts[4]===0);
          const {n,max,mean,codes}=result;
          assert.equal(n,19716);
          if(layered){
            assert.ok(max<.005&&mean<.00005&&codes<=2);
            assert.equal(hash,baseline[hashes.size]);
          }else{
            assert.ok(max<.02&&mean<.005&&codes<=4);
            baseline.push(hash);
          }
          hashes.add(hash);
          await tap('ArrowRight');
        }
        await tap('KeyM');
      }
      assert.equal(hashes.size,6);
      assert.equal(digest(await p.pixels()),digest(start));
    });
  }
});

test('07.03 a standalone print changes title, mip level and camera, then resets exactly',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    assert.ok(await p.ev("location.protocol==='file:'&&!wl.step&&!wl.prog"));
    async function read(code){
      if(code){
        const prev=await p.ev('wl.world.cinema.stats.frames');
        await key(p,code);
        assert.ok(await p.until('wl.world.cinema.stats.frames>'+prev,12000));
      }
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
      return digest(png(await p.shot()).rgba);
    }
    const initial=await read();
    const hashes=[initial,await read('ArrowLeft'),await read('KeyM'),await read('KeyD'),await read('Space')];
    assert.equal(new Set(hashes).size,5);
    assert.equal(await read('KeyR'),initial);
    assert.ok(await p.ev("document.getElementById('trap').hidden"));
    t.diagnostic(JSON.stringify({release:true,hashes}));
  },true);
});
