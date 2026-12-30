// The published world and the incoming world have disjoint single-sample
// outputs. Only the multisample planes can bridge a first-view budget gap.
// A larger budget must not turn a successful switch into a failed switch.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack} from './maps.mjs';
import {player} from './player.mjs';

const MiB=2**20;
function build(kind,limit,cap){
  const pbr=kind==='pbr',image=kind!=='geometry';
  const patch=(s,child)=>{
    if(limit&&!child)s=s.replace('scenes:{','scenes:{budgetMB:'+limit/MiB+',');
    if(cap&&child)s=s.replace('adaptive:false','adaptive:false,budgetMB:'+cap/MiB);
    // The packed color and occlusion bytes are identical. Changing the
    // normal convention forces the other image to be independently uploaded.
    if(pbr)s=s.replace(/texture (\w+) from "(.*?)" srgb mipmap/,
      'texture $1 from "$2" '+(child?'normal_gl':'normal_dx')+' "n.png" orm "orm.png" srgb mipmap')
      .replace(/sample2d\((\w+),f.uv\).xyz/,'sample_pbr($1,f,f.uv,1.0).albedo');
    return s;
  };
  return pack(fixture({patch,w:128,h:128,rootMap:pbr||kind==='different',childMap:image,
    alter:kind==='different'?1:0})).html;
}
async function sample(kind,{limit,cap,error,validation=false}={}){
  const p=await player(build(kind,limit,cap),{packed:true,diagnostics:true});
  const {wl,opened:[d]}=p,report=()=>wl.scenes.report();
  const enter=async code=>{
    p.dispatch('keyup',{code,preventDefault(){}});p.key(code);wl.step(1);
    await wl.scenes.settled();return report();
  };
  const tiles=()=>d.allocations.filter(t=>t.sampleCount===4&&t.alive);
  const images=()=>d.uploaded.filter(x=>x.texture.width===128&&x.texture.height===128);
  const old=report().device,root=wl.renderer,planes=tiles(),initial=images();
  const saving=root.viewport().attachments.filter(x=>x.samples===4).reduce((n,x)=>n+x.bytes,0);
  assert.equal(planes.length,3);
  assert.equal(initial.length,kind==='pbr'?2:kind==='different'?1:0);
  let injected=false;
  if(validation){
    // Fail the new, private radiance resolve after an image and planes
    // have been acquired. Reject that lease without destroying A's aliases.
    const make=d.dev.createTexture;
    d.dev.createTexture=desc=>{
      const t=make(desc);
      if(desc.format==='rg11b10ufloat'&&desc.sampleCount===1&&desc.size[0]===p.nodes.gpu.width){
        d.dev.createTexture=make;injected=true;
        d.dev.gate=Promise.resolve(Error('late resolve validation'));
      }
      return t;
    };
  }
  let r=await enter('Digit1');
  if(error||validation){
    assert.equal(r.current,0);assert.equal(r.rejected,1);
    assert.equal(wl.renderer,root);assert.ok(root.alive);
    for(const k of ['bytes','refs','entries','scenes','host','retiring','promised'])assert.equal(r.device[k],old[k],k);
    assert.ok(planes.every(t=>t.alive)&&initial.every(x=>x.texture.alive));
    assert.equal(tiles().length,3);
    if(error){
      assert.equal(r.lastError.code,error);
      assert.ok(r.lastError.details.shortfall>0);
      assert.equal(images().length,initial.length,'uploaded pixels for a known refusal');
    }else{
      assert.ok(injected);assert.match(r.lastError.message,/late resolve validation/);
      assert.equal(images().length,initial.length+1);
      assert.ok(!images().at(-1).texture.alive);
    }
    assert.ok(wl.frame(0));
    if(validation){await enter('KeyR');r=await enter('Digit1');}
  }
  if(!error){
    assert.equal(r.current,1,kind+' '+JSON.stringify(r.lastError));
    assert.equal(r.device.retiring,0);assert.equal(r.device.scenes,1);
    assert.equal(r.device.promised,0);
    assert.equal(tiles().length,3);
    const uploads=kind==='geometry'?0:1;
    assert.equal(images().length,initial.length+uploads+Number(validation));
    if(kind==='pbr'){
      assert.ok(initial[0].texture.alive&&!initial[1].texture.alive);
      assert.equal(wl.textures.stats.Other.reused,true);
    }
    if(kind==='different')assert.ok(!initial[0].texture.alive);
    assert.ok(planes.every(t=>t.alive===!!limit));
  }
  const {peak,bytes,refs,scenes,limit:actual}=r.device;
  assert.ok(peak<=actual);
  const result={peak,bytes,refs,scenes,saving,world:wl.renderer.viewport().worldCharged};
  p.dispatch('pagehide',{persisted:false});await wl.scenes.settled();await turn();
  assert.equal(report().device.bytes,0);assert.equal(tiles().length,0);
  assert.ok(images().every(x=>!x.texture.alive));
  return result;
}

for(const kind of ['geometry','png','different','pbr']){
  const full=await sample(kind);
  // A 4,464-byte arena and a 128x128 mipmapped RGBA image (87,380 B)
  // exercise separate windows after an otherwise affordable layout.
  const gaps=kind==='geometry'?[8192,1024]:[131072,8192];
  for(const gap of gaps){
    assert.ok(gap<full.saving);
    const actual=await sample(kind,{limit:full.peak-gap});
    assert.deepEqual(actual,{...full,peak:full.peak-full.saving});
  }
  if(kind==='pbr'){
    const limit=full.peak-8192;
    await sample(kind,{limit:full.peak-full.saving-1024,error:'BUDGET'});
    await sample(kind,{limit,cap:full.world-1024,error:'WORLD_BUDGET'});
    await sample(kind,{limit,validation:true});
  }
}
console.log('first-view quota: geometry, PNG, differing texels, packed PBR, caps and failed resolves passed');
