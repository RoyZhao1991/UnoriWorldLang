import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {mirrorPrograms,mirrorStage,surfaceCall} from '../src/mirror-programs.mjs';
import {webPage} from '../src/web.mjs';
import {mem,src} from './util.mjs';

function world(release){
  const ids=Array.from({length:25},(_,i)=>i);
  const code=`mesh Tile {
 let a=vert(vec3(0.0))
 let b=vert(vec3(1.0,0.0,0.0))
 let c=vert(vec3(0.0,1.0,0.0))
 tri(a,b,c)
}
${ids.map(i=>'material M'+i+(i%2?' two_sided':'')+' { surface(f){ return Surface{normal:f.normal,albedo:f.tint.xyz,rough:'+((i+5)/32)+'} } }').join('\n')}
world {
${ids.map(i=>'place Tile with M'+i+' at transform(vec3('+i+'.0,0.0,0.0),NO_ROTATION,vec3(1.0))').join('\n')}
}
on view(_a) {
 camera { eye: vec3(0.0,1.0,5.0), look: vec3(0.0) }
 reflection {height:-0.5}
}`;
  return compile(mem,{...src(code),portable:true,release});
}

for(const release of [false,true])test('finite mirror branches regenerate full individual stages without sharing surface values, release='+release,()=>{
  const c=world(release);
  const mod=new WebAssembly.Module(c.wasm);
  const text=k=>new TextDecoder().decode(WebAssembly.Module.customSections(mod,'world.'+k)[0]);
  const original=text('wgsl'),meta=JSON.parse(text('meta'));
  const snapshot=structuredClone(meta),plan=mirrorPrograms(meta,original);
  assert.ok(plan);
  assert.equal(plan.groups.flat().length,25);
  assert.equal(new Set(plan.groups.flat()).size,25);
  assert.equal(plan.groups.length,4);
  for(const group of plan.groups){
    assert.ok(group.length>1&&group.length<=8);
    const states=new Set(group.map(i=>!!meta.materials[i].twoSided));
    assert.equal(states.size,1);
    assert.ok(plan.shader.includes('@fragment fn wl_mirror_'+group[0]+'('));
    for(const [j,i] of group.entries()){
      const name=meta.materials[i].entry.mf;
      const start=original.indexOf('@fragment fn '+name+'(');
      assert.ok(start>=0);
      const branch=original.slice(original.indexOf('{',start),original.indexOf('\n}',start)+2);
      const body=(j?'case '+i+'u':'default')+': '+branch;
      assert.ok((release?plan.shader.replace(/^[ \t]+/gm,'').replace(/\n{2,}/g,'\n'):plan.shader).includes(body));
    }
  }
  assert.equal(plan.shader.match(/shade\(o, s, v, d, variance\)/g).length,25);
  assert.deepEqual(meta,snapshot);
  const html=webPage(c);
  assert.match(html,/policy==='webkit'/);
  assert.match(html,/wl_mirror_choice/);
  const checkPage=webPage({...c,release:!release});
  assert.ok(checkPage.includes(JSON.stringify(plan)), 'calls must use final Wasm symbols even with a different host build');
  assert.ok(!html.includes('/*mirror-programs*/'));
  // A custom stage or a changed return type must stay independent.
  const k=plan.groups[0][0];
  const altered=original.replace('@fragment fn '+meta.materials[k].entry.mf+'(','@fragment fn otherMirror(');
  assert.equal(mirrorPrograms(meta,altered).groups.flat().includes(k),false);
  assert.equal(mirrorPrograms(meta,original.replaceAll('shade(o, s, v, d, variance)','other(o, s, v, d, variance)')),undefined);
  assert.deepEqual(meta,snapshot);
});
test('snapshot recognition checks texture pages, bump, render state and ABI',()=>{
  const materials=Array.from({length:32},(_,i)=>({entry:{mf:'mf_'+i,mv:'mv'},textures:[9,3],page:i%2,bump:i%3===0,blend:i>20}));
  const meta={materials,reflection:true,batches:materials.map((_,mat)=>({mat})),texturePages:[[3,9],[9,3]]};
  const code=materials.map((m,i)=>mirrorStage(m,surfaceCall('paint_'+i,m.page?[0,1]:[1,0],false,m.bump))).join('');
  const p=mirrorPrograms(meta,code);
  for(const g of p.groups)assert.equal(new Set(g.map(i=>materials[i].blend)).size,1);
  assert.equal(p.groups.flat().length,32);
  assert.match(p.shader,/relief\(o.world, paint_0\(.+tex_1, tex_0\)\)/);
  const broken=structuredClone(meta);
  broken.materials[0].page=1;
  broken.materials[1].mask=true;
  broken.materials[2].entry.mv='other';
  assert.deepEqual(mirrorPrograms(broken,code).groups.flat().filter(i=>i<3),[]);
  for(const field of ['cinema','universe','patches','presentation','scenes','cells']){
    assert.equal(mirrorPrograms({...meta,[field]:true},code),undefined);
  }
  assert.equal(mirrorPrograms(meta,code+'/* ignored */'),undefined);
  assert.equal(mirrorPrograms(meta,'fn wl_mirror_0(){}\n'+code),undefined);
  assert.equal(mirrorPrograms(meta,code+code),undefined);
});
