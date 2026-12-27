// Original source for the small articulated product in examples/imported.
// Run: node toolkits/assets/fixture.mjs /tmp/hinge.glb
import {Document,NodeIO} from '@gltf-transform/core';
import {mat4,quat} from 'gl-matrix';
import {buildSolid} from './solid.mjs';
import {finish} from '../../src/mesh.mjs';
import sharp from 'sharp';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export async function fixture() {
  const d=new Document(), b=d.createBuffer('parts');
  const accessor=(type,values,Type=Float32Array)=>d.createAccessor().setBuffer(b).setType(type).setArray(Type.from(values));
  const scene=d.createScene('Studio'), root=d.createNode('Station'), motor=d.createNode('Pivot'), elbow=d.createNode('Lever pin').setTranslation([0,.18,0]);
  d.getRoot().setDefaultScene(scene);
  scene.addChild(root);
  root.addChild(motor);motor.addChild(elbow);
  const shell=d.createMaterial('Pale enamel').setBaseColorFactor([.74,.77,.84,1]).setMetallicFactor(.36).setRoughnessFactor(.26);
  const strip=await sharp(Uint8Array.from([245,118,32,245,118,32,245,118,32,255,199,130]),{raw:{width:4,height:1,channels:3}}).png().toBuffer();
  const orange=d.createMaterial('Amber').setBaseColorTexture(d.createTexture('Stripe').setImage(strip).setMimeType('image/png')).setRoughnessFactor(.28).setMetallicFactor(.47);
  const steel=d.createMaterial('Blue steel').setBaseColorFactor([.07,.15,.23,1]).setMetallicFactor(.7).setRoughnessFactor(.27);
  async function model(name,recipe,material) {
    const {pos,idx}=await buildSolid(recipe);
    const geometry=finish({pos,idx,nrm:Array(pos.length).fill(0),uv:Array(pos.length/3*2).fill(0)},.8);
    const uv=[];
    for(let i=0;i<geometry.pos.length;i+=3) uv.push((geometry.pos[i]+.38)*2.9,geometry.pos[i+1]);
    const primitive=d.createPrimitive().setIndices(accessor('SCALAR',geometry.idx,Uint16Array)).setMaterial(material)
      .setAttribute('POSITION',accessor('VEC3',geometry.pos)).setAttribute('NORMAL',accessor('VEC3',geometry.nrm)).setAttribute('TEXCOORD_0',accessor('VEC2',uv));
    return d.createMesh(name).addPrimitive(primitive);
  }
  const plate=await model('Mount',{type:'difference',children:[
    {type:'box',size:[2.35,.31,.9]},
    {type:'array',count:2,step:[1.9,0,0],child:{type:'cylinder',radius:.075,height:.6,segments:16,rotate:[90,0,0],translate:[-.95,0,0]}}
  ]},shell);
  root.addChild(d.createNode('Mount').setMesh(plate).setTranslation([0,-.22,0]));
  const ring=await model('Bushing',{type:'cylinder',height:.11,radius:.26,segments:32},steel);
  for(const side of [-1,1]) motor.addChild(d.createNode('Side '+side).setTranslation([0,.18,side*.205]).setMesh(ring));
  const arm=await model('Actuator',{type:'loft',rings:[
    [[-.21,0,-.14],[-.21,0,.14],[.21,0,.14],[.21,0,-.14]],
    [[-.15,.4,-.12],[-.15,.4,.12],[.15,.4,.12],[.15,.4,-.12]],
    [[-.09,1.45,-.09],[-.09,1.45,.09],[.09,1.45,.09],[.09,1.45,-.09]]
  ]},orange);
  const p=arm.listPrimitives()[0], pos=p.getAttribute('POSITION'), joints=[],weights=[],delta=[];
  for(let i=0;i<pos.getCount();i++) {
    const y=pos.getElement(i,[])[1];
    joints.push(0,1,0,0);
    const blend=y>.3?1:0;
    weights.push(1-blend,blend,0,0);
    delta.push(0,y>1?.31:0,0);
  }
  arm.setWeights([0]).setExtras({targetNames:['Extension']});
  p.setAttribute('JOINTS_0',accessor('VEC4',joints,Uint16Array)).setAttribute('WEIGHTS_0',accessor('VEC4',weights));
  p.addTarget(d.createPrimitiveTarget('Extension').setAttribute('POSITION',accessor('VEC3',delta)));
  const matrices=[...mat4.create(),...mat4.fromTranslation([], [0,-.18,0])];
  const skin=d.createSkin('Hinge').addJoint(motor).addJoint(elbow).setSkeleton(motor).setInverseBindMatrices(accessor('MAT4',matrices));
  const armNode=d.createNode('Telescopic arm').setMesh(arm).setSkin(skin);
  root.addChild(armNode);
  const clip=d.createAnimation('Actuate');
  const input=accessor('SCALAR',[0,1,2,3,4]);
  function channel(node,path,output,mode='LINEAR') {
    const sampler=d.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(mode);
    clip.addSampler(sampler);
    clip.addChannel(d.createAnimationChannel().setSampler(sampler).setTargetPath(path).setTargetNode(node));
  }
  channel(elbow,'rotation',accessor('VEC4',[-.78,0,.78,0,-.78].flatMap(a=>quat.setAxisAngle([],[0,0,1],a))));
  channel(armNode,'weights',accessor('SCALAR',[.1,.8,0,1,.1]));
  channel(root,'translation',accessor('VEC3',[0,.06,0,-.06,0].flatMap(x=>[x,0,0])));
  return d;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  await new NodeIO().write(resolve(process.argv[2]),await fixture());
}
