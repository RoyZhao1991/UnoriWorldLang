// Exercise the real linked Wasm and bundled renderer on a CPU recording device.
// Check attachment lifetimes and commands here. Pixel equality needs a real GPU.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';

// Descriptors are mutable. Snapshot load/store, resolve and scissor at encoding,
// preserving texture identities through the submitted command buffer.
function record(driver){
  const {dev}=driver,create=dev.createCommandEncoder,submit=dev.queue.submit;
  driver.commands=[];
  dev.createCommandEncoder=(...args)=>{
    const e=create(...args),begin=e.beginRenderPass,finish=e.finish,read=e.copyTextureToBuffer,ops=[];
    e.beginRenderPass=desc=>{
      const p=begin(desc),z=desc.depthStencilAttachment;
      const op={depth:z?.view.source,load:z?.depthLoadOp,store:z?.depthStoreOp,used:[],
        colors:Array.from(desc.colorAttachments,c=>({value:c.view?.source,out:c.resolveTarget?.source,load:c.loadOp,store:c.storeOp}))};
      ops.push(op);
      return {...p,setBindGroup(i,g,...a){
        op.used.push(...g.entries.map(e=>e.resource?.source).filter(Boolean));
        p.setBindGroup(i,g,...a);
      },setScissorRect(...a){op.clip=a;p.setScissorRect(...a);}};
    };
    e.copyTextureToTexture=(from,to,size)=>{
      assert.deepEqual(Array.from(from.origin),Array.from(to.origin));
      ops.push({src:from.texture,dst:to.texture,rect:[...from.origin,...size]});
    };
    e.copyTextureToBuffer=(from,...a)=>{ops.push({src:from.texture});read(from,...a);};
    e.finish=()=>({...finish(),ops});
    return e;
  };
  dev.queue.submit=commands=>{
    for(const {ops} of commands){
      for(const op of ops){
        for(const t of [op.depth,...(op.colors??[]).map(c=>c.value)])if(t)assert.ok(t.alive);
        for(const t of [op.src,op.dst,...(op.used??[]),...(op.colors??[]).map(c=>c.out)])if(t){
          assert.ok(t.alive);assert.equal(t.sampleCount,1,'sampled, resolved or copied a scratch plane');
        }
      }
      driver.commands.push(ops);
    }
    submit(commands);
  };
}
function page(patch,release=false,budget){
  const decorate=(source,child)=>{
    const s=patch?patch(source,child):source;
    return !child&&budget?s.replace('scenes:{','scenes:{budgetMB:'+budget+','):s;
  };
  return pack(fixture({rootMap:false,childMap:false,patch:decorate,release}),false,!release).html;
}
async function setup(html,packed=false,release=false){
  const p=await player(html,{manual:!release,packed,onDevice:record}),{wl,opened:[d]}=p;
  const report=()=>wl.scenes.report(),last=()=>d.commands.at(-1);
  const tap=code=>{p.dispatch('keyup',{code,preventDefault(){}});p.key(code);wl.step(1);};
  async function stage(){
    // The hidden first draw has submitted, but the old world is still live.
    p.dispatch('pagehide',{persisted:true});tap('Digit1');
    for(let i=0;i<2000&&!report().rejected&&report().waitingFor!=='pagehide';i++)await turn();
    assert.equal(report().waitingFor,'pagehide',report().lastError?.message);
    assert.equal(report().current,0);assert.equal(report().device.scenes,2);
    return last();
  }
  async function resume(){
    p.dispatch('pageshow',{persisted:true});await wl.scenes.settled();
    assert.equal(report().device.scenes,1);
  }
  async function close(){
    p.dispatch('pagehide',{persisted:false});await wl.scenes.settled();await turn();
    assert.equal(report().device.bytes,0);
    assert.ok(d.allocations.filter(x=>x.sampleCount===4).every(x=>!x.alive));
  }
  return {...p,d,report,last,stage,tap,resume,close};
}
const planes=p=>[p.depth,...p.colors.map(c=>c.value)];
const outputs=p=>p.colors.map(c=>c.out).filter(Boolean);
function same(a,b){
  assert.equal(a.length,b.length);
  for(const [i,t] of a.entries())assert.equal(t,b[i]);
}
function disjoint(a,b){for(const t of a)assert.ok(!b.includes(t));}
function main(ops,count=1){
  const passes=ops.filter(x=>x.depth?.sampleCount===4);
  assert.equal(passes.length,count);
  for(const [i,p] of passes.entries()){
    const a=planes(p);
    assert.equal(new Set(a).size,a.length,'simultaneous attachment alias');
    same(a,planes(passes[0]));
    const load=i?'load':'clear',store=i===count-1?'discard':'store';
    for(const c of [p,...p.colors]){
      assert.equal(c.load,load);assert.equal(c.store,store);
    }
  }
  return passes.at(-1);
}

// The original two worlds cannot hold two independent 4K multisample sets
// under the default 1 GiB limit. Use the actual descriptors, never a scaled
// canvas. The recording device does not allocate the underlying pixel arrays.
const charts=page();
for(const packed of [true,false]){
  const p=await setup(charts,packed),{wl,nodes:{gpu},report,last}=p;
  const resize=(width,height)=>{gpu.width=width;gpu.height=height;wl.frame(0);};
  const small=planes(main(last()));
  resize(3840,2160);await wl.scenes.settled();
  const a=main(last()),b=main(await p.stage());
  const shared=planes(a);
  same(shared,planes(b));disjoint(outputs(a),outputs(b));
  assert.ok(small.every(t=>!t.alive));
  assert.ok(shared.every(t=>t.width===3840&&t.height===2160&&t.sampleCount===4));
  const items=wl.renderer.viewport().attachments.filter(x=>x.samples===4);
  assert.deepEqual(Array.from(items,x=>x.role),['depth','radiance.samples','distance.samples']);
  assert.equal(a.colors[0].value.format,packed?'rg11b10ufloat':'rgba16float');
  const saving=items.reduce((n,x)=>n+x.bytes,0),{bytes,limit}=report().device;
  assert.equal(saving,3840*2160*4*(packed?12:16));
  assert.equal(limit,2**30);assert.ok(bytes<=limit&&bytes+saving>limit);
  // Shrinking A cannot retire B's planes. B's obsolete canvas must not publish.
  resize(128,72);await turn();
  const next=planes(main(last()));
  disjoint(shared,next);assert.ok(shared.every(t=>t.alive));
  await p.resume();assert.equal(report().current,0);
  assert.match(report().lastError.message,/Viewport changed/);
  assert.ok(shared.every(t=>!t.alive));assert.ok(next.every(t=>t.alive));
  await p.close();
}

// Physical savings never discount a world's explicit resource budget.
{
  const patch=(s,child)=>child?s.replace('adaptive:false','adaptive:false,budgetMB:256'):s;
  const p=await setup(page(patch),true),{wl,nodes:{gpu},report,last}=p;
  gpu.width=3840;gpu.height=2160;wl.frame(0);await wl.scenes.settled();
  const before=report().device.bytes,live=planes(main(last()));
  p.tap('Digit1');await wl.scenes.settled();
  const {lastError,device,current}=report();
  assert.equal(current,0);assert.equal(lastError.code,'WORLD_BUDGET');
  const q=lastError.details;
  assert.equal(q.worldLimit,256*2**20);
  assert.equal(q.shared,3840*2160*4*12);
  assert.equal(q.deviceRequired,q.required-q.shared);
  assert.ok(q.deviceRequired<=q.deviceAvailable&&q.deviceRequired<=q.worldAvailable);
  assert.equal(q.shortfall,q.required-q.worldAvailable);
  assert.ok(q.shortfall>0);assert.equal(device.bytes,before);
  wl.frame(0);same(live,planes(main(last())));
  await p.close();
}

const optical=layers=>s=>{
  const materials=['material Gloss { surface(f) { return Surface{normal:f.normal,albedo:vec3(0.2),metal:0.75,rough:0.15,mirror:0.8,scene_reflection:0.9} } }'];
  const views=['reflection {normal:vec3(0.0,1.0,0.0),height:0.0}'];
  if(layers){
    materials.push('material Overlay display blend {surface(f){return Surface{albedo:vec3(0.6),normal:f.normal,opacity:0.6,unlit:true}}}');
    views.push('draw asset.Block with Overlay at transform(vec3(0.5,0.5,3.0),NO_ROTATION,vec3(0.1))','if localKeys!=1 {');
    for(let i=0;i<3;i++){
      materials.push('material Layer'+i+' medium layer '+i+' { surface(f) { return Medium{normal:f.normal,ior:1.4,thickness:0.03} } }');
      views.push('draw asset.Block with Layer'+i+' at transform(vec3(0.0,0.5,'+(i+1)+'.0),NO_ROTATION,vec3(1.0,1.0,0.05))');
    }
    views.push('}');
  }
  return s.replace('place asset.Block with asset.Brushed','place asset.Block with Gloss')
    .replace('world {',materials.join('\n')+'\nworld {').replace('  for k in',views.join('\n')+'\n  for k in');
};
// Use actual high-water charges from a successful unbudgeted pair to
// place a second run halfway inside the sample-plane savings. The original
// public viewport, assets, input, command workload and precision stay fixed.
async function compare(patch,{layers=false,release=false},verify){
  let budget,full;
  const activate=async(p,code)=>{
    p.key(code);await p.step();await p.wl.scenes.settled();
    return p.last();
  };
  for(const pressure of [false,true]){
    const p=await setup(page(patch,release,budget),false,release);
    const first=p.last(),count=layers?4:1,a=main(first,count);
    const bytes=planes(a).reduce((n,t)=>n+t.width*t.height*t.sampleCount*(t.format==='rgba16float'?8:4),0);
    if(pressure&&layers){
      // A cheap frame with invisible interfaces cannot prove a later one
      // will not load coverage. A strained pool must keep this world private.
      p.tap('Digit1');await p.wl.scenes.settled();
      const {current,lastError,device}=p.report();
      assert.equal(current,0);assert.equal(lastError.code,'BUDGET');
      assert.equal(lastError.details.shared,0);
      assert.ok(device.limit<full&&device.limit+bytes>full);
      p.wl.frame(0);same(planes(a),planes(main(p.last(),4)));
      await p.close();continue;
    }
    const second=release?await activate(p,'Digit1'):await p.stage(),b=main(second,count);
    const {peak,limit}=p.report().device;
    if(pressure){
      assert.ok(peak<=limit&&limit<full);
      assert.equal(peak+bytes,full);
      same(planes(a),planes(b));
    }else{
      full=peak;
      budget=Math.floor((full-bytes/2)/1024)/1024;
      disjoint(planes(a),planes(b));
    }
    disjoint(outputs(a),outputs(b));
    if(release){
      assert.equal(p.wl.renderer,undefined);
      assert.equal(p.report().current,1);
      let old=b;
      for(const [code,id] of [['Digit0',0],['Digit1',1]]){
        const next=main(await activate(p,code));
        assert.equal(p.report().current,id);
        (pressure?same:disjoint)(planes(old),planes(next));
        assert.ok(outputs(old).every(t=>!t.alive));
        assert.ok(planes(next).every(t=>t.alive));
        old=next;
      }
    }else{
      await verify(p,first,second,a,b);
      await p.resume();assert.equal(p.report().current,1);
      assert.ok(planes(b).every(t=>t.alive));
    }
    assert.ok(outputs(a).every(t=>!t.alive));
    if(!pressure)assert.ok(planes(a).every(t=>!t.alive));
    await p.close();
  }
}

for(const layers of [false,true])await compare(optical(layers),{layers},async({wl,last,tap},first,second,a)=>{
  // Fallback HDR makes radiance, distance and coupling identical descriptors.
  const sameFormat=a.colors.slice(0,3).map(c=>c.value);
  assert.deepEqual(sameFormat.map(t=>t.format),Array(3).fill('rgba16float'));
  assert.ok(sameFormat.every(t=>t.usage===sameFormat[0].usage&&t.width===a.depth.width&&t.height===a.depth.height));
  const single=ops=>ops.flatMap(x=>x.colors?[...outputs(x),...planes(x).filter(t=>t?.sampleCount===1)]:[]);
  disjoint(single(first),single(second));
  assert.ok(first.some(x=>x.depth?.sampleCount===1&&x.colors[0]?.value?.mipLevelCount===4),'mirror');
  if(layers){
    // Even if media become invisible, these worlds can load earlier samples.
    tap('Space');wl.frame(0);same(planes(a),planes(main(last())));
    tap('Space');wl.frame(0);same(planes(a),planes(main(last(),4)));
  }else{
    wl.frame(0);same(planes(a),planes(main(last())));
    const shadow=first.find(x=>x.depth?.depthOrArrayLayers===3).depth;
    assert.ok(last().some(x=>x.clip&&x.depth===shadow&&x.load==='load'),'private shadow history');
  }
});

// A clipped update resolves into A's temporary single-sample tiles. Only
// the scissored rectangle is copied back into its own persistent outputs.
const clipped=s=>{
  const local='mesh Wave { form.box(vec3(0.0),vec3(1.0),NO_ROTATION)\n displaced(0.02,0.04) }\n'+
      'material Current medium deep { displace(v){ return vec3(0.0,0.02*sin(v.time),0.0) }\n surface(f){return Medium{normal:f.normal}} }';
  const src=s.replace('world {',local+'\nworld {\n place Wave with Current at transform(vec3(0.0,0.7,0.0),NO_ROTATION,vec3(0.16))');
  return 'use form from "std/form"\n'+src.slice(0,src.indexOf('for k in'))+'\n}';
};
await compare(clipped,{},async({wl,last},_first,_second,a,b)=>{
  wl.frame(0);
  const clip=main(last()),copies=last().filter(x=>x.dst);
  same(planes(a),planes(clip));assert.equal(copies.length,2);
  assert.ok(clip.clip[2]*clip.clip[3]<a.depth.width*a.depth.height);
  for(const x of copies)assert.deepEqual(x.rect,clip.clip);
  same(copies.map(x=>x.src),outputs(clip));same(copies.map(x=>x.dst),outputs(a));
  disjoint(outputs(clip),[...outputs(a),...outputs(b)]);
  wl.renderer.redraw();wl.frame(0);
  assert.equal(main(last()).colors[1].out,undefined,'unchanged view distance');
  assert.ok(last().some(x=>x.used?.includes(a.colors[1].out)));
  await wl.renderer.readRadiance();assert.equal(last()[0].src,a.colors[0].out);
  await wl.pixels();
  const display=last()[0].src;
  assert.equal(display.sampleCount,1);disjoint([display],[...outputs(a),...outputs(b)]);
});

// Single-sample direct output never enters the multisample attachment pool.
{
  const patch=s=>s.replace('world {','material Screen display { surface(f){return Surface{albedo:f.tint.xyz,normal:f.normal,unlit:true}} }\nworld {')
    .replaceAll('with asset.Brushed','with Screen').replaceAll('with Enamel','with Screen');
  const p=await setup(page(patch));
  const depth=ops=>ops.find(x=>x.depth).depth;
  const a=depth(p.last()),b=depth(await p.stage());
  assert.equal(a.sampleCount,1);assert.equal(b.sampleCount,1);assert.notEqual(a,b);
  await p.resume();assert.ok(!a.alive&&b.alive);await p.close();
}

// Bundled release pages have no manual renderer API. Exercise actual
// input routing and teardown across three consecutive handoffs.
await compare(undefined,{release:true});
console.log('scene attachments: isolated by default, pressure fallback, 4K, HDR roles, refraction, partial refresh and release passed');
