import test from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';
import {frame} from './grazing-replay.mjs';
import {build,press,state,triangles,unowned} from './resident-rays.mjs';
import {routeServer} from './resident-wl-fixture.mjs';
import {webPage} from '../src/web.mjs';

// A's automatic material runs a vertex program in the mirror. A second
// placement of A can pin that same page through the primary view, even
// when its prefetch is off. B stays fine and uses explicit radiance.
function mixed(source){
  return source.replace('[true,false]','[false,true]').replace('4096','6144')
    .replace('mesh Badge[2](k){','mesh Badge[2](k){\n  displaced(0.26,0.26)')
    .replace(/material Enamel [\s\S]*?state want:/,`
state front:bool=false
state raised:bool=false
uniform slide:f32=0.0
on key "KeyV" down {front=!front}
on key "KeyD" down {raised=!raised}
material Enamel {
  displace(v){return vec3(0.0,slide,0.0)}
  varying(v){return vec4(v.uv,0.4+0.08*v.world.y+0.2*slide,1.0)}
  surface(f){return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:vec3(0.96,f.attr.z,0.05)}}
}
material Plain {
  surface(f){return Surface{normal:f.normal,unlit:true,albedo:vec3(0.0),glow:vec3(0.0,1.0,0.0)}}
}
state want:`)
    .replace('Badge[1] with Enamel','Badge[1] with Plain')
    .replace('  if showA {',`
  slide=if raised {0.25} else {0.0}
  if front {
    draw Badge[0] with Plain at transform(vec3(0.0,0.0,0.6),NO_ROTATION,vec3(0.08)) radiance vec3(0.0)
  }
  if showA {`);
}

async function shot(p){
  const {hdr,rgba,faces}=await p.ev('('+frame+')(0,640)');
  const pixels=await p.ev(`(()=>{
    const a=capture.hdr,raw=new Float16Array(a.buffer,a.byteOffset,a.length/2);
    let red=0,y=0,blue=0,green=0;
    for(let i=0;i<640*360;i++){
      if(raw[4*i]>.8){red++;y+=Math.floor(i/640);}
      if(raw[4*i+2]>.8)blue++;
      if(raw[4*i+1]>.9)green++;
    }
    return {red,y:y/red,blue,green,attr:raw[4*(640*180+179)+1]};
  })()`);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  return {hdr,rgba,faces,...pixels};
}

test('07.03 visible placement pins an unrequested mirror page through displacement and varying updates',async t=>{
  const program=build(mixed),server=await routeServer(program);
  t.after(()=>server.close());
  server.pages.set('reference',webPage(build(s=>unowned(mixed(s)))));
  const b=await launch({width:640,height:360,developer:false});
  t.after(()=>b.close());
  const p=await server.open(b),ref=await server.open(b,'reference');
  await p.settle();await ref.settle();
  const sample=async (keys,front,requested,raised)=>{
    await press(p,...keys);await press(ref,...keys);
    const s=await state(p),fine=front||requested;
    assert.deepEqual(s.status,[requested?2:0,2]);
    assert.deepEqual(s.counts,[front?1:0,0]);
    assert.equal(await p.ev('wl.stats().views[0].instances'),front?2:1);
    assert.equal(s.detail.ready,fine?2:1);
    const result=await shot(p);
    assert.equal(result.faces,triangles([fine?0:1,0])+(front?1560:0));
    assert.ok(result.blue>10000&&result.red>10000);
    assert.equal(result.green>0,front);
    assert.ok(Math.abs(result.attr-(raised?.45:.4))<.003,JSON.stringify(result));
    if(fine)assert.deepEqual(result,await shot(ref));
    return {result,builds:s.builds,evicted:s.detail.evicted};
  };
  const base=await sample([],false,false,false);
  const moved=await sample(['KeyD'],false,false,true);
  assert.equal(moved.builds,base.builds);
  assert.ok(Math.abs(base.result.y-moved.result.y-15)<.5);
  const pinned=await sample(['KeyV'],true,false,true);
  const wanted=await sample(['Digit1'],true,true,true);
  assert.deepEqual(wanted,pinned);
  assert.deepEqual(await sample(['Digit1'],true,false,true),pinned);
  const released=await sample(['KeyV'],false,false,true);
  assert.equal(released.evicted,1);
  assert.deepEqual(released.result,moved.result);
  const prefetched=await sample(['Digit1'],false,true,true);
  for(const k of ['hdr','rgba'])assert.notEqual(prefetched.result[k],moved.result[k]);
  const restored=await sample(['Digit1','KeyD'],false,false,false);
  assert.deepEqual(restored.result,base.result);
  assert.equal(restored.evicted,2);
  assert.deepEqual([...p.errors(),...ref.errors()],[]);
});
