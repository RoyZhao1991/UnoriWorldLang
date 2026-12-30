import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as turn} from 'node:timers/promises';
import {fixture,pack,mapInputs,map,root} from './maps.mjs';
import {compile} from '../../src/compile.mjs';
import {player} from './player.mjs';

async function sample({budget=51,release=false,alias=false,late=false,other='srgb',both=false}={}){
  const patch=(s,child)=>{
    if(child)return alias==='source'?s.replace('"leaf.png"','"root.png"'):s;
    s=s.replace('adaptive:false','adaptive:false,budgetMB:'+budget)
      .replace('place asset.Block with Finish','place asset.Block with asset.Brushed')
      .replace('phase+=dt*drive','phase=f32(localKeys)')
      .replace('material Finish','texture Alternate from "leaf.png" '+other+' mipmap repeat\nmaterial Flip { surface(f){return Surface{normal:f.normal,albedo:sample2d(Alternate,f.uv).xyz*f.tint.xyz,rough:0.33}} }\nmaterial Finish');
    const loop=s.slice(s.indexOf('for k in'),s.lastIndexOf('}'));
    const duplicate=loop.replace('with Finish','with Flip');
    return s.replace(loop,'if localKeys==1 || localKeys==3 { '+duplicate+(both?loop:'')+'}else{ '+loop+'}');
  };
  const c=fixture({patch,childMap:!!alias,alter:1,w:512,h:384,release});
  const {html}=pack(c);
  const page=await player(html,{manual:!release,diagnostics:true});
  const {wl,key,opened:[d]}=page;
  const report=()=>wl.scenes.report();
  const allocations=()=>d.allocations.filter(t=>t.width===512&&t.height===384);
  const images=()=>d.uploaded.filter(t=>t.texture.width===512&&t.texture.height===384);
  const digest=x=>createHash('sha256').update(x).digest('hex');
  const mark=()=>({desc:JSON.stringify(wl.io.read()),peak:report().device.peak});
  const states=[mark()];
  const contents=[];
  function inspect(){
    const active=wl.io.read().localKeys%2?'Alternate':'Spectrum';
    const binding=name=>6+c.meta.textures.find(t=>t.name===name).id;
    const slots=d.groups.findLast(g=>g.entries.length>=8&&g.entries.slice(0,6).every(e=>e.resource?.buffer)).entries;
    const texture=slots[binding(active)].resource.source;
    assert.ok(texture.alive);
    const pixels=images().findLast(upload=>upload.texture===texture);
    contents.push(digest(pixels.bytes));
    if(budget===51)assert.equal(slots[binding(active==='Spectrum'?'Alternate':'Spectrum')].resource.source.width,1);
  }
  inspect();
  const next=async()=>{
    page.dispatch('keyup',{code:'Space',preventDefault(){}});
    key('Space');
    if(release)await page.step();else{wl.step(1);wl.frame(0);}
    await turn();states.push(mark());
  };
  const gate=Promise.withResolvers();
  if(late){
    const write=d.dev.queue.writeTexture;
    d.dev.queue.writeTexture=function(desc,...rest){
      if(desc.texture.width===512){
        d.dev.gate=gate.promise;
        d.dev.queue.writeTexture=write;
      }
      return write.call(this,desc,...rest);
    };
  }
  await next();
  if(late){
    await next();
    assert.equal(report().lastError?.code,'WORLD_BUDGET');
    assert.equal(images().length,2);
    assert.ok(!wl.frame(0));assert.equal(images().length,2);
    gate.resolve(null);await turn();
    assert.ok(wl.frame(0));assert.equal(images().length,3);
    inspect();
    assert.equal(contents[0],contents[1]);
    assert.equal(allocations().length,1);
    return;
  }
  if(alias||both||other!=='srgb'){
    assert.equal(report().lastError?.code,'WORLD_BUDGET');
    assert.equal(images().length,1);
    assert.equal(allocations().length,1);
    assert.ok(allocations()[0].alive);
    return;
  }
  inspect();
  for(let i=0;i<3;i++){await next();inspect();}
  assert.equal(report().rejected,0);
  assert.equal(allocations().length,budget===51?1:2);
  assert.equal(images().length,budget===51?5:2);
  const hashes=images().map(x=>digest(x.bytes));
  assert.notEqual(hashes[0],hashes[1]);
  for(const [i,h] of hashes.entries())assert.equal(h,hashes[i%2]);
  if(budget===51){
    assert.ok(states.every(row=>row.peak===states[0].peak));
    if(!release){
      const stats=wl.textures.stats;
      assert.equal(stats.Spectrum.evictions,2);assert.equal(stats.Alternate.evictions,2);
      assert.equal(stats.Spectrum.uploadedBytes,3*512*384*4);
      assert.equal(stats.Alternate.uploadedBytes,2*512*384*4);
      assert.equal(stats.Alternate.bytes,0);
    }
  }
  const visible=states.map(s=>s.desc);
  page.dispatch('pagehide',{persisted:false});
  for(let i=0;i<1000&&!d.counts.destroy;i++)await turn();
  assert.equal(d.counts.destroy,1);
  assert.ok(allocations().every(x=>!x.alive));
  return {hashes:hashes.slice(0,2),visible,contents};
}
for(const release of [false,true]){
  assert.deepEqual(await sample({release}),await sample({release,budget:52}));
}
for(const opt of [{alias:'source'},{alias:'target'},{late:true},{other:'linear'},{both:true}])await sample(opt);

// Exercise atomic admission and LRU order with four different private
// images, all byte-distinct and equal in dimensions and interpretation.
async function batch(budget,sequence){
  const patch=(s,child)=>{
    if(child)return s;
    const codes=[...new Set(sequence.join(''))];
    const declarations=codes.map(id=>'texture T'+id+' from "m'+id+'.png" srgb mipmap clamp\n'+
      'material M'+id+' { surface(f){return Surface{normal:f.normal,albedo:sample2d(T'+id+',f.uv).xyz,rough:0.33}} }').join('\n');
    s=s.replace('adaptive:false','adaptive:false,budgetMB:'+budget).replace('world {',declarations+'\nworld {');
    const loop=s.slice(s.indexOf('for k in'),s.lastIndexOf('}'));
    return s.replace(loop,sequence.map((ids,n)=>'if localKeys=='+n+' {\n'+
      [...ids].map(id=>loop.replace('with asset.Brushed','with M'+id)).join('\n')+'}').join('\n')+'\n');
  };
  const opts=mapInputs({rootMap:false,childMap:false,patch});
  const readImage=p=>map(512,384,Number(/m(\d+)\.png$/.exec(p)[1]));
  const c=compile(root,{...opts,readImage});
  const {wl,key,dispatch,opened:[d]}=await player(pack(c).html);
  const sent=()=>d.uploaded.filter(t=>t.texture.width===512&&t.texture.height===384);
  const peak=wl.scenes.report().device.peak;
  const states=[];
  for(const [i,ids] of sequence.entries()){
    if(i){
      dispatch('keyup',{code:'Space',preventDefault(){}});key('Space');wl.step(1);wl.frame(0);await turn();
    }
    const pressure=wl.scenes.report().lastError;
    const rows=Object.entries(wl.textures.stats).filter(([,v])=>v.bytes).map(([name,v])=>name.slice(1)).sort().join('');
    states.push([rows,sent().length,pressure?.code??null]);
    if(!pressure)for(const id of ids)assert.ok(rows.includes(id));
  }
  const bySlot=sent().map(t=>t.texture.id);
  const e=wl.scenes.report().device;
  assert.ok(e.peak<=budget*1048576&&e.active<=e.peak);
  if(sequence[0].length>1)assert.equal(e.peak,peak);
  return {states,distinct:new Set(bySlot).size};
}
assert.deepEqual(await batch(52,['0','1','0','2']),{
  states:[['0',1,null],['01',2,null],['01',2,null],['02',3,null]],distinct:2});
assert.deepEqual(await batch(52,['01','23','01']),{
  states:[['01',2,null],['23',4,null],['01',6,null]],distinct:2});
assert.deepEqual(await batch(51,['0','12']),{
  states:[['0',1,null],['0',1,'WORLD_BUDGET']],distinct:1});
