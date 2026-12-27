import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

const cloud=(count,cap,extent=1)=>`
  observe perf
  output status:f32=-1.0
  on tick(dt){status=perf.contact_overflow}
  cloud {count:${count},seed:615,emitter:"box",extent:[${extent},${extent},${extent}],collision:0.125,stiffness:32,restitution:0.5,contactLimit:${cap}}
`;

// Work in the page, transferring only the final result and error bounds.
async function run(p,fn){
  const r=await p.ev('('+fn+')(wl.world.cloud)',60000);
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  return r;
}

test('02.05 all 130816 dense contacts, coincident particles and exact replay',async t=>{
  await (await harness(t))('02.05',async p=>{
    const got=await run(p,async c=>{
      const n=512;
      const rows=Array.from({length:n},(_,i)=>({position:[
        (i%8)/128,((i>>3)%8)/128,(i>>6)/128]}));
      rows[3].position=rows[2].position;
      c.write(0,rows);const before=await c.snapshot();
      c.step(1/64);
      const after=await c.snapshot(),v=new Float32Array(after.particles);
      let pairs=0,error=0;
      for(let i=0;i<n;i++){
        const ref=[0,0,0];
        for(let j=0;j<n;j++)if(i!==j){
          const d=rows[i].position.map((x,k)=>x-rows[j].position[k]),len=Math.hypot(...d);
          if(len>=.125)continue;
          if(j<i)pairs++;
          for(let k=0;k<3;k++)ref[k]+=(len>0?d[k]/len:k===0?Math.sign(i-j):0)*(.125-len)*.5;
        }
        for(let k=0;k<3;k++)error=Math.max(error,Math.abs(ref[k]-v[i*24+4+k]));
      }
      c.restore(before);c.step(1/64);
      const replay=new Uint32Array((await c.snapshot()).particles);
      return {pairs,error,overflow:c.stats.contactOverflow,replayed:new Uint32Array(v.buffer).every((v,i)=>v===replay[i])};
    });
    console.log('dense',got);
    assert.equal(got.pairs,130816);assert.ok(got.error<.0001);
    assert.equal(got.overflow,0);assert.ok(got.replayed);
  });
});

test('02.05 bounded hash handles 131072 slots in known pairs and replays every byte',async t=>{
  await (await harness(t))(cloud(131072,192),async p=>{
    const got=await run(p,async c=>{
      const n=131072;
      for(let k=0;k<n;k+=4096)c.write(k,Array.from({length:4096},(_,i)=>{
        const j=(i+k)>>1;
        return {position:[(j%256)-128+(i%2)/16,(j>>8)-128,0]};
      }));
      const saved=await c.snapshot();
      c.step(.015625);const a=await c.snapshot(),v=new Float32Array(a.particles);
      let bad=0;
      for(let i=0;i<n;i++)if(v[24*i+4]!==((i%2)?1:-1)/32||v[24*i+5]!==0||v[24*i+6]!==0)bad++;
      c.restore(saved);c.step(.015625);const b=new Uint32Array((await c.snapshot()).particles);
      return {bad,overflow:a.contactOverflow,same:new Uint32Array(v.buffer).every((x,i)=>x===b[i])};
    });
    console.log('sparse',got);assert.deepEqual(got,{bad:0,overflow:0,same:true});
  });
});

test('02.05 overloaded clusters reject the entire collision pass, report and restore the latch',async t=>{
  await (await harness(t))(cloud(2048,128),async p=>{
    const got=await run(p,async c=>{
      const saved=await c.snapshot();
      c.write(0,Array.from({length:2048},(_,i)=>({position:i<2046?[0,0,0]:[10+i%2*.0625,0,0]})));
      c.step(.015625);
      const saturated=await c.snapshot(),v=new Float32Array(saturated.particles);
      const clean=v.every((x,i)=>(i%24<4||i%24>6)||x===0);
      c.restore(saved);c.step(.015625);
      const first=(await c.snapshot()).contactOverflow;
      c.restore(saturated);
      return {clean,over:saturated.contactOverflow,first,again:c.stats.contactOverflow};
    });
    assert.deepEqual(got,{clean:true,over:1,first:0,again:1});
  });
});

test('02.05 release .wl can observe the latched overload without reading the simulation',async t=>{
  await (await harness(t))(cloud(2048,128,0),async p=>{
    assert.ok(await p.until('wl.io.read().status===1'));
  },true);
});

test('02.05 irregular multi-neighbour sums, negative coordinates, restitution and replay',async t=>{
  await (await harness(t))(cloud(1027,320),async p=>{
    const r=await run(p,async c=>{
      const n=1027,rows=[];
      let seed=237815;
      const rand=()=>Math.fround(((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)-.5);
      for(let i=0;i<n;i++)rows.push({position:[rand(),rand(),rand()],velocity:[rand(),rand(),rand()],age:i%37===0?-1:0});
      c.write(0,rows);
      const saved=await c.snapshot();c.step(1/64);const gpu=await c.snapshot();
      const a=new Float32Array(gpu.particles);
      let error=0,pairs=0;
      for(let i=0;i<n;i++)if(rows[i].age===0){
        const ref=rows[i].velocity.slice();
        for(let j=0;j<n;j++)if(i!==j&&rows[j].age===0){
          const d=rows[i].position.map((x,k)=>x-rows[j].position[k]),r=Math.hypot(...d);
          if(r>=.125)continue;
          if(i<j)pairs++;
          const speed=rows[i].velocity.reduce((s,x,k)=>s+(x-rows[j].velocity[k])*d[k]/r,0);
          for(let k=0;k<3;k++)ref[k]+=d[k]/r*((.125-r)*.5-.75*Math.min(0,speed));
        }
        for(let k=0;k<3;k++)error=Math.max(error,Math.abs(ref[k]-a[24*i+4+k]));
      }
      c.restore(saved);c.step(1/64);
      const again=new Uint32Array((await c.snapshot()).particles);
      return {error,pairs,same:new Uint32Array(a.buffer).every((v,i)=>v===again[i]),overflow:gpu.contactOverflow};
    });
    console.log('irregular',r);
    assert.ok(r.error<.00001);assert.ok(r.pairs>2000);assert.equal(r.overflow,0);assert.equal(r.same,true);
  });
});

test('02.05 external WL positions and velocities feed back after an elastic step',async t=>{
  await (await harness(t))(new URL('collision-wl-external.wl',import.meta.url),async p=>{
    const got=await run(p,async c=>{
      const g=wl.world.compute;
      wl.step(1);
      const pos=await g.read('pos'),v=await g.read('speed');
      let bad=0;
      for(let i=0;i<65536;i++){
        const dx=(i%2)?1:-1;
        const expected=(((i>>1)%256)-127.5)+dx*(.03125+1/60);
        if(v[i*4]!==dx||Math.abs(pos[4*i]-expected)>.00001)bad++;
      }
      const tracked=await c.track(1);
      return {bad,tracked:tracked.position,first:Array.from(pos.slice(0,3))};
    });
    assert.equal(got.bad,0);assert.deepEqual(got.tracked,got.first);
  });
});

test('02.05 one million coincident slots report pressure without a quadratic pass',async t=>{
  await (await harness(t))(cloud(1048576,512,0),async p=>{
    const got=await run(p,async c=>{
      c.step(1/64);
      const a=await c.track(1),b=await c.track(1048576);
      return {a:a.velocity,b:b.velocity,count:c.stats.count};
    });
    assert.deepEqual(got,{a:[0,0,0],b:[0,0,0],count:1048576});
    assert.ok(await p.until('wl.world.cloud.stats.contactOverflow===1'));
  });
});

test('02.05 paused immediately after two queued steps still reports a late overflow',async t=>{
  await (await harness(t))(cloud(1024,256),async p=>{
    await run(p,async c=>{
      c.step(.015625);
      c.write(0,Array.from({length:1024},()=>({position:[0,0,0]})));
      c.step(.015625);
      wl.world.pause();
      return true;
    });
    assert.ok(await p.until('wl.world.cloud.stats.contactOverflow===1'));
    await p.ev('wl.world.cloud.reset();true');
    assert.equal(await p.ev('wl.world.cloud.stats.contactOverflow'),-1);
  });
});
