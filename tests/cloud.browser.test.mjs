import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

const scene=(count,extra='',wall=true)=>`
use stock from "std/stock"
program "cloud" {tick_rate:60hz}
universe {adaptive:false}
cloud {count:${count},radius:3.0, ${extra}}
material Cube {surface(f){return Surface{albedo: vec3(0.1),normal:f.normal}}}
${wall?'world {place stock.Block with Cube at translate(vec3(0.0))}':''}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0}}
`;
async function run(t,source,job,{release=false,width=320,height=240}={}){
  const dir=mkdtempSync(join(tmpdir(),'wl-cloud-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width,height,developer:false});t.after(()=>b.close());
  const file=join(dir,'cloud.html');
  writeFileSync(file,webPage(compile(mem,{...src(source),portable:true,release})));
  const p=await b.page(pathToFileURL(file).href+(release?'':'?manual=1&size='+width+'x'+height));
  await p.ready(35000);
  const result=await p.ev('('+job+')(wl.world.cloud,wl.world)',60000);
  assert.deepEqual(p.errors(),[]);
  if(!release){
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    assert.equal(await p.ev('!!wl.trap'),false);
  }
  return result;
}

test('depth, layer policy, masks, lasso, generations, highlighting and snapshots in the active world',async t=>{
  const x=await run(t,scene(6,'baseId:100,'),async(c,w)=>{
    c.write(0,[
      {position:[0,0,-1],color:[0,1,0,1]},
      {position:[0,0,1],color:[0,0,1,1],data:41,flags:7},
      {position:[0,0,2],color:[1,0,0,0.2],data:42,flags:8},
      {position:[0,0,2],color:[0,1,1,0.05],data:43,flags:9},
      {position:[0.9,0,2],flags:7},
      {position:[-0.9,0,2],flags:7}
    ]);
    const image=await wl.pixels();
    const at=async opts=>await c.pick(160,120,opts);
    const front=await at({}),solid=await at({alpha:0.5});
    const list=async o=>(await c.layers(160,120,o)).hits.map(h=>h.id);
    const layers=await list({}),all=await list({through:true});
    const region=await c.query({rect:[140,100,180,140],flags:3,data:[40,42]});
    const lasso=await c.query({polygon:[[160,95],[187,120],[160,145],[135,120]],limit:1});
    const saved=await w.snapshot();const hit=await w.pick(160,120);
    const strong=await wl.pixels();
    const chosen=c.stats.selected;
    c.configure({density:0});await wl.pixels();const keep=await at({});
    c.write(2,[{generation:1,position:[0,0,2]}]);await wl.pixels();
    const stale=await at({});
    w.restore(saved);
    const back=await wl.pixels();
    const track=await c.track(102),miss=await w.pick(0,0);
    const e=document.createElement('span');
    c.annotate(102,e,{label:h=>'ID '+h.data});await wl.pixels();
    await new Promise(r=>setTimeout(r,20));
    const label=[e.hidden,e.textContent,e.style.left,e.style.top];
    c.annotate(null);
    return {front,solid,layers,all,region,lasso,chosen,keep,stale,track,miss,label,
      same:image.every((v,i)=>v===back[i]),changed:image.some((v,i)=>v!==strong[i]),hit:hit.id};
  });
  assert.equal(x.front.id,102);assert.equal(x.hit,102);assert.equal(x.chosen,102);
  assert.equal(x.solid.id,101);assert.deepEqual(x.layers,[102,103,101]);assert.deepEqual(x.all,[102,103,101,100]);
  assert.equal(x.region.total,1);assert.equal(x.region.hits[0].id,101);
  assert.equal(x.lasso.total,3);assert.equal(x.lasso.truncated,true);assert.equal(x.lasso.hits.length,1);
  assert.equal(x.keep.id,102);assert.equal(x.stale,null);assert.equal(x.miss,null);
  assert.equal(x.track.inFrame,true);assert.equal(x.track.data,42);
  assert.deepEqual(x.label,[false,'ID 42','50%','50%']);
  assert.ok(x.changed);assert.ok(x.same);
});

test('GPU surface emission, seeded replay, contacts, field sampling, birth and retirement',async t=>{
  const x=await run(t,scene(4096,'emitter:"surface",surface:[0,0,0,1,0,0,0,1,0, 2,0,0,5,0,0,2,1,0],'),async(c)=>{
    const snap=await c.snapshot();
    const a=new Float32Array(snap.particles);
    let count=0,bad=0;
    for(let i=0;i<4096;i++){
      const u=a[24*i],v=a[24*i+1];
      if(u>=2)count++;
      if(v<0||u<0||v+(u>=2?(u-2)/3:u)>1.000001)bad++;
    }
    c.configure({emitter:'box',origin:[8,8,8],collision:0.1,restitution:1,stiffness:0,trail:0.1});
    c.reset();c.write(0,[{position:[0,0,0],velocity:[1,0,0]},{position:[0.04,0,0],velocity:[-1,0,0]}]);
    c.step(0.01);
    const left=await c.track(1),right=await c.track(2);
    const storage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC;
    const d=wl.renderer.device;
    const field=d.createBuffer({size:32,usage:storage});
    d.queue.writeBuffer(field,0,new Float32Array([0,0,0,0,2,0,0,0]));
    c.bindField(field,{dims:[2,1,1]});c.configure({collision:0,gravity:[0,1,0],flow:[0,0,1]});
    c.write(0,[{position:[0.5,0,0],life:0.2,data:4000000000}]);c.step(0.125);
    const value=await c.track(1);
    c.step(0.125);const recycled=await c.track(1);
    c.configure({loop:false});c.step(0.25);const dead=await c.track(1);
    c.bindField(null);field.destroy();
    c.configure({loop:true,noise:0.4,vortex:1,attract:0.3,emitter:'ring',delay:0,origin:[0,0,0]});
    c.reset();const ring=await c.track(71);c.step(0.1);const first=await c.track(71);
    c.reset();c.step(0.1);const again=await c.track(71);
    c.configure({emitter:'point',delay:1});c.reset();
    const hidden=await c.track(52);c.step(1);
    const shown=await c.track(52);
    return {count,bad,left,right,value,recycled,dead,first,again,hidden,shown,ring};
  });
  assert.equal(x.bad,0);assert.ok(x.count>2920&&x.count<3220,x.count);
  assert.deepEqual(x.left.velocity,[-1,0,0]);assert.deepEqual(x.right.velocity,[1,0,0]);
  assert.ok(x.left.position[0]<x.left.tail[0]);assert.ok(x.left.tail[0]<0);
  assert.deepEqual(x.value.velocity,[0.125,0.125,0.125]);
  assert.equal(x.recycled.generation,1);assert.equal(x.recycled.data,4000000000);assert.equal(x.dead,null);
  assert.equal(x.ring.position[1],0);assert.deepEqual(x.first,x.again);
  assert.equal(x.hidden,null);assert.ok(x.shown);
});

test('instanced mesh hit uses the projected triangle and external positions, not the dot radius',async t=>{
  const x=await run(t,scene(2,'mesh:[-1,-1,0,1,-1,0,0,1,0],spin:0.5,scale:1.0,'),async(c)=>{
    const d=wl.renderer.device;
    const ext=d.createBuffer({size:32,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
    d.queue.writeBuffer(ext,0,new Float32Array([0,0,2,0, 1.8,0,2,0]));
    const colors=d.createBuffer({size:32,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
    d.queue.writeBuffer(colors,0,new Float32Array([0.25,0.5,0.75,0.5, 1,2,1,1]));
    c.bindColors(colors);c.bindPositions(ext);c.step(0.2);await wl.pixels();
    const hit=await c.pick(160,145),miss=await c.pick(131,91),follow=await c.track(1);
    const less=c.budget(50,16);const more=c.budget(10,16);
    c.configure({lodNear:1,lodFar:2,lodDensity:0,density:1});
    await wl.pixels();const far=await c.query();
    c.select(2);await wl.pixels();const marked=await c.query();
    c.bindPositions(null);c.bindColors(null);ext.destroy();colors.destroy();
    return {hit,miss,follow,less,more,far,marked};
  });
  assert.equal(x.hit.id,1);assert.equal(x.miss,null);
  assert.deepEqual(x.follow.color,[0.25,0.5,0.75,0.5]);assert.deepEqual(x.hit.color,x.follow.color);
  assert.deepEqual(x.follow.position,[0,0,2]);assert.ok(Math.abs(x.follow.angle-0.1)<1e-6);
  assert.ok(x.less<1&&x.less<x.more);assert.equal(x.far.total,0);assert.equal(x.marked.total,1);assert.equal(x.marked.hits[0].id,2);
});

test('offline release exposes cloud picking and CPU-free simulation in the public world API',async t=>{
  const x=await run(t,scene(127,'emitter:"point",origin:[0,0,1],'),async(c,w)=>{
    w.pause();
    return {count:c.stats.count,id:(await w.pick(160,120))?.id,debug:!!wl.prog,trap:document.getElementById('trap').hidden};
  },{release:true});
  assert.deepEqual(x,{count:127,id:1,debug:false,trap:true});
});

test('02.07 multi-segment ribbon uses external positions and rewinds with the buffer',async t=>{
  const x=await run(t,scene(2,'segments:4,trail:0.3,positions:"pos",',false)+`
storage pos:[vec4;2]
compute trail(i,step,_dt) tick -> pos {return vec4(f32(step)*0.1,f32(i),0.0,1.0)}
`,async(c,w)=>{
    wl.step(8);await wl.pixels();
    const snap=await w.snapshot();
    wl.step(6);const later=await c.snapshot();
    w.restore(snap);wl.step(6);await wl.pixels();
    const replay=await c.snapshot();
    return {history:[...new Float32Array(snap.cloud.history)],a:[...new Float32Array(later.history)],b:[...new Float32Array(replay.history)]};
  });
  assert.equal(x.history.length,32);assert.ok(x.history[0]>x.history[4]&&x.history[4]>x.history[8]);
  assert.notDeepEqual(x.history,x.a);assert.deepEqual(x.a,x.b);
});

test('contact hash with negative coordinates and bucket aliases matches all pairs',async t=>{
  const x=await run(t,scene(512,'collision:0.125,stiffness:32,restitution:0.5,',false),async c=>{
    const rows=[];
    let seed=971;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    for(let j=0;j<512;j++){
      // Periodic displacements by 512 cells force collisions in the hash table.
      const p=[Math.fround((j%2)*64+random()-0.5),Math.fround(random()-0.5),Math.fround(random()-0.5)];
      rows.push({position:p,velocity:[random()-.5,random()-.5,random()-.5].map(Math.fround)});
    }
    c.write(0,rows);c.step(1/64);
    const actual=new Float32Array((await c.snapshot()).particles);
    let contacts=0,error=0;
    for(const [i,a] of rows.entries()){
      const v=a.velocity.slice();
      for(const b of rows){
        if(a===b)continue;
        const d=a.position.map((p,k)=>p-b.position[k]),dist=Math.hypot(...d);
        if(dist>=.125)continue;
        contacts++;
        const n=d.map(x=>x/dist);
        const inward=Math.min(0,n.reduce((s,z,k)=>s+z*(a.velocity[k]-b.velocity[k]),0));
        for(let k=0;k<3;k++)v[k]+=n[k]*(.5*(.125-dist)-.75*inward);
      }
      for(let k=0;k<3;k++)error=Math.max(error,Math.abs(actual[24*i+4+k]-v[k]));
    }
    return {contacts,error};
  });
  assert.ok(x.contacts>500);assert.ok(x.error<1e-5,JSON.stringify(x));
});
