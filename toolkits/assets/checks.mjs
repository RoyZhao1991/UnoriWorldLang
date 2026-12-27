// Explicit authoring-only suite. Root tests can run without npm install.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NodeIO} from '@gltf-transform/core';
import sharp from 'sharp';
import {convert} from './import.mjs';
import {fixture} from './fixture.mjs';
import {audit,buildSolid} from './solid.mjs';
import {compile} from '../../src/compile.mjs';
import {instantiate} from '../../wl.mjs';

async function temp(t) {
  const dir=await mkdtemp(join(tmpdir(),'wl-author-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return name=>join(dir,name);
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5, a+' vs '+b);
test('GLB and loose glTF share scene, pose, curve, material and texture data',async t=>{
  const path=await temp(t), io=new NodeIO();
  for(const type of ['glb','gltf']) {
    const doc=await fixture(), file=path('hinge.'+type);
    await io.write(file,doc);
    const out=path(type), m=await convert(file,out);
    assert.equal(m.materials[2].maps.BaseColor,0);
    assert.deepEqual(m.meshes[2].targets,['T0_Extension']);
    assert.equal(m.nodes.length,7);
    assert.equal(m.meshes.length,3);
    assert.equal(m.draws.length,4);
    const p=instantiate(compile(join(out,'main.wl')));
    p.init();for(let i=0;i<30;i++)p.tick();
    near(p.state('main.pose2')[5],-.39);
    near(p.state('main.shape2'),.45);
    near(p.state('main.frame3')[0],.03);
    await assert.rejects(convert(file,out),/new output directory/);
  }
});

test('STEP holds a value, cubic Hermite uses time-scaled tangents, ORM / normal / mask compile',async t=>{
  const path=await temp(t), doc=await fixture(), root=doc.getRoot();
  const samplers=root.listAnimations()[0].listSamplers();
  samplers[0].setInterpolation('STEP');
  samplers[1].setInterpolation('CUBICSPLINE').getOutput().setArray(new Float32Array([0,0,1, 0,1,0, 0,0,0, 0,1,0, 0,0,0]));
  const texture=root.listTextures()[0];
  root.listMaterials()[2].setAlphaMode('MASK').setNormalTexture(texture).setMetallicRoughnessTexture(texture).setOcclusionTexture(texture).setEmissiveTexture(texture);
  await new NodeIO().write(path('track.glb'),doc);
  const m=await convert(path('track.glb'),path('out'));
  assert.equal(m.images.length,2);
  const p=instantiate(compile(path('out/main.wl')));
  p.init();for(let i=0;i<30;i++)p.tick();
  near(p.state('main.pose2')[5],-.78);
  near(p.state('main.shape2'),.625);
});

test('common raster formats, SVG alpha contour and watertight extrusion',async t=>{
  const path=await temp(t);
  for(const ext of ['png','jpeg','webp','gif','tiff','avif']) {
    const f=path('input.'+ext);
    await sharp({create:{width:20,height:12,channels:4,background:'#ff8000'}}).toFormat(ext).toFile(f);
    const {images}=await convert(f,path(ext));
    assert.equal(images[0].height,12);
    assert.equal(images[0].width,20);
  }
  const file=path('icon.svg');
  await writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path fill-rule="evenodd" d="M4 4H60V60H4Z M16 16H48V48H16Z"/></svg>');
  const img=await convert(file,path('svg'));
  assert.equal(img.images[0].width,128);
  assert.match(await readFile(path('svg/outline.wl'),'utf8'),/pub fn point/);
  const model=await convert(file,path('svg3d'),{depth:.1});
  assert.equal(model.meshes[0].topology.closed,true);
  near(model.meshes[0].solid.volume,.1*(56*56-32*32)/4096);
});

test('Boolean, swept, lofted, revolved and array solids preserve analytical volumes and closed edges',async()=>{
  const box={type:'box',size:[1,1,1]},children=[box,{...box,translate:[.4,0,0]}];
  const profile=[[0,0],[1,0],[1,1],[0,1]];
  for (const [recipe,volume] of [
    [{type:'difference',children},.4],[{type:'intersection',children},.6],[{type:'union',children},1.4],
    [{type:'array',child:box,count:4,step:[2,0,0],mirror:[1,0,0]},4],
    [{type:'loft',rings:[0,2].map(z=>profile.map(p=>[...p,z]))},2],
    [{type:'sweep',profile,path:[[0,0,0],[0,0,1],[0,0,3]]},3],
    [{type:'revolve',profile,segments:32},16*Math.sin(Math.PI/16)]
  ]) {
    const model=await buildSolid(recipe);
    assert.equal(audit(model).closed,true);
    near(model.solid.volume,volume);
  }
  await assert.rejects(buildSolid({type:'loft',rings:[[[0,0,0],[1,0,0],[2,0,0]],[[0,0,1],[1,0,1],[2,0,1]]]}),/degenerate/);
  await assert.rejects(buildSolid({type:'sweep',profile,path:[[0,0,0],[0,0,0]]}),/degenerate/);
  await assert.rejects(buildSolid({type:'difference',children:[box,box]}),/empty/);
  const open=audit({pos:[0,0,0,1,0,0,0,1,0],idx:[0,1,2,0,1,2,0,1,1]});
  assert.equal(open.degenerate,1);
  assert.equal(open.winding,3);
  assert.equal(open.closed,false);
});

test('corrupt/unsupported assets fail without a partial destination',async t=>{
  const path=await temp(t);
  await writeFile(path('bad.obj'),'v 0 0 0\nf 1 1 1');
  await assert.rejects(convert(path('bad.obj'),path('out')),/degenerate/);
  await writeFile(path('bad.gltf'),JSON.stringify({asset:{version:'2.0'},extensionsRequired:['KHR_draco_mesh_compression']}));
  await assert.rejects(convert(path('bad.gltf'),path('out')),/required extensions/);
  await writeFile(path('bad.glb'),'invalid binary');
  await assert.rejects(convert(path('bad.glb'),path('out')));
  const doc=await fixture();
  doc.getRoot().listAnimations()[0].listChannels()[2].setTargetNode(doc.getRoot().listNodes()[2]);
  await new NodeIO().write(path('unsupported.glb'),doc);
  await assert.rejects(convert(path('unsupported.glb'),path('out')),/non-root translation/);
  assert.ok(!(await readdir(path(''))).some(name=>name.startsWith('out')));
});
