// Independent Babylon implementation. The parameter grid and signed instance
// coordinates are authored here. No WorldLang geometry or shaders are imported.
export async function babylon(width,height,shading,grid){
  const [
    {WebGPUEngine},{Constants},{Scene},{FreeCamera},{Vector3,Vector4},
    {Mesh},{ShaderMaterial},{RenderTargetTexture},{MultiRenderTarget}
  ]=await Promise.all([
    import('/@babylonjs/core/Engines/webgpuEngine.js'),
    import('/@babylonjs/core/Engines/constants.js'),
    import('/@babylonjs/core/scene.js'),
    import('/@babylonjs/core/Cameras/freeCamera.js'),
    import('/@babylonjs/core/Maths/math.vector.js'),
    import('/@babylonjs/core/Meshes/mesh.js'),
    import('/@babylonjs/core/Materials/shaderMaterial.js'),
    import('/@babylonjs/core/Materials/Textures/renderTargetTexture.js'),
    import('/@babylonjs/core/Materials/Textures/multiRenderTarget.js')
  ]);
  await import('/@babylonjs/core/Meshes/thinInstanceMesh.js');
  await import('/@babylonjs/core/Engines/WebGPU/Extensions/engine.multiRender.js');
  const canvas=document.querySelector('canvas')??document.body.appendChild(document.createElement('canvas'));
  const feature='rg11b10ufloat-renderable';
  const engine=new WebGPUEngine(canvas,{antialias:false,powerPreference:'high-performance',
    enableAllFeatures:false,premultipliedAlpha:false,deviceDescriptor:{requiredFeatures:[feature]}});
  await engine.initAsync();
  engine.setSize(width,height,true);
  const device=engine._device;
  device.addEventListener('uncapturederror',e=>(globalThis.errs??=[]).push(e.error.message));
  if(!device.features.has(feature)||!engine.getCaps().rg11b10ufColorRenderable)
    throw Error('Babylon requires renderable rg11b10ufloat');
  engine.useReverseDepthBuffer=true;
  const scene=new Scene(engine);
  scene.useRightHandedSystem=true;
  const camera=new FreeCamera('eye',new Vector3(0,0,7),scene);
  camera.setTarget(Vector3.Zero());
  camera.layerMask=1;camera.fov=.927295218;camera.minZ=.1;
  scene.activeCamera=camera;
  const mesh=new Mesh('screen',scene);
  mesh.setVerticesData('position',[-1,-1,0, 3,-1,0, -1,3,0]);
  mesh.setIndices([0,1,2]);
  mesh.alwaysSelectAsActiveMesh=true;
  const target=new MultiRenderTarget('relief',{width,height},2,scene,{
    types:[Constants.TEXTURETYPE_UNSIGNED_INT_10F_11F_11F_REV,Constants.TEXTURETYPE_HALF_FLOAT],
    formats:[Constants.TEXTUREFORMAT_RGBA,Constants.TEXTUREFORMAT_RG],
    generateMipMaps:false,generateDepthBuffer:true,generateStencilBuffer:false,samples:4,
    samplingModes:Array(2).fill(Constants.TEXTURE_NEAREST_SAMPLINGMODE)
  });
  const [color,distance]=target.textures;
  const half=(name,mat)=>{
    const out=new RenderTargetTexture(name,{width:width/2,height:height/2},scene,{
      type:Constants.TEXTURETYPE_HALF_FLOAT,format:Constants.TEXTUREFORMAT_RG,generateMipMaps:false,
      generateDepthBuffer:false,samplingMode:Constants.TEXTURE_BILINEAR_SAMPLINGMODE,gammaSpace:false
    });
    out.wrapU=out.wrapV=Constants.TEXTURE_CLAMP_ADDRESSMODE;
    out.renderList=[mesh];
    out.setMaterialForRendering(mesh,mat);
    return out;
  };
  target.samples=4;
  if(target.samples!==4)throw Error('Babylon MSAA unavailable');
  const hdr=color.getInternalTexture()._hardwareTexture.underlyingResource;
  if(hdr.format!=='rg11b10ufloat'||hdr.sampleCount!==1||hdr.width!==width||hdr.height!==height||
      !(hdr.usage&GPUTextureUsage.COPY_SRC))throw Error('unexpected Babylon HDR attachment');
  const screenVertex=(sign)=>`attribute position:vec3f;
varying coords:vec2f;
@vertex fn main(input:VertexInputs)->FragmentInputs {
  vertexOutputs.coords=input.position.xy*vec2f(.5,-.5)+.5;
  vertexOutputs.position=vec4f(input.position.x,${sign}input.position.y,0.,1.);
}`;
  function material(name,fragmentSource,uniforms,samplers,vertexSource=screenVertex('-')){
    const mat=new ShaderMaterial(name,scene,{vertexSource,fragmentSource},{
      attributes:['position'],uniforms,samplers,shaderLanguage:1
    });
    mat.backFaceCulling=false;
    mat.disableDepthWrite=true;
    return mat;
  }
  const frame='uniform cameraX:vec4f;\nuniform cameraY:vec4f;\nuniform cameraZ:vec4f;\nvarying coords:vec2f;\n';
  const wall=material('sky',frame+shading.sky+`
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  fragmentOutputs.fragData0=backdrop(input.coords,uniforms.cameraX,uniforms.cameraY,uniforms.cameraZ);
  fragmentOutputs.fragData1=vec4f(62016.,0.,0.,0.);
}`,['cameraX','cameraY','cameraZ'],[]);
  wall.depthFunction=Constants.GEQUAL;
  const common=`uniform control:vec4f;
varying point:vec3f;
varying localPoint:vec3f;
varying frameAndID:vec4f;
`;
  const alloy=new ShaderMaterial('strip',scene,{
    vertexSource:common+`attribute position:vec3f;
attribute world0:vec4f;
attribute world1:vec4f;
attribute world2:vec4f;
attribute world3:vec4f;
uniform projectionX:vec4f;
uniform projectionY:vec4f;
uniform projectionZ:vec4f;
uniform projectionW:vec4f;
`+shading.field+`
@vertex fn main(input:VertexInputs)->FragmentInputs {
  let id=f32(input.instanceIndex);
  let src=profile(input.position.xy,id,uniforms.control);
  vertexOutputs.point=src.point;
  vertexOutputs.localPoint=input.position;
  vertexOutputs.frameAndID=vec4f(src.normal,id);
  let clip=projectStrip(src.point,uniforms.projectionX,uniforms.projectionY,uniforms.projectionZ,uniforms.projectionW);
  vertexOutputs.position=vec4f(clip.x,-clip.y,clip.zw);
}`,fragmentSource:common+'uniform cameraAt:vec4f;\n'+shading.lighting+`
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  fragmentOutputs.fragData0=lighting(input.point,input.frameAndID,input.localPoint,uniforms.control,uniforms.cameraAt);
  let distance=clamp(1./max(.000016,input.position.w),0.,62000.);
  fragmentOutputs.fragData1=vec4f(floor(distance),fract(distance),0.,0.);
}`
  },{attributes:['position'],uniforms:['control','projectionX','projectionY','projectionZ','projectionW','cameraAt'],shaderLanguage:1});
  alloy.backFaceCulling=false;
  alloy.depthFunction=Constants.GREATER;
  const {indices,points,count}=grid();
  const instances=new Float32Array(count*16);
  for(let i=0;i<count;i++){
    const base=16*i;
    instances[base]=instances[base+5]=instances[base+10]=instances[base+15]=1;
    instances[base+12]=i;
  }
  const geometry=new Mesh('relief',scene);
  geometry.setVerticesData('position',points);
  geometry.setIndices(indices);
  geometry.material=alloy;
  geometry.alwaysSelectAsActiveMesh=true;
  geometry.layerMask=2;
  geometry.thinInstanceSetBuffer('matrix',instances,16,true);
  const depth=target.depthStencilTexture?._hardwareTexture.underlyingResource;
  if(depth?.format!=='depth32float'||!engine.useReverseDepthBuffer)throw Error('expected reversed depth32float');
  const contact=material('ambient',frame+'var distanceMap:texture_2d<f32>;\n'+shading.contact+`
@fragment fn main(input:FragmentInputs)->FragmentOutputs{
  fragmentOutputs.color=contact(distanceMap,input.coords,input.position.xy,uniforms.cameraX,uniforms.cameraY,uniforms.cameraZ);
}`,['cameraX','cameraY','cameraZ'],['distanceMap']);
  contact.setTexture('distanceMap',distance);
  const raw=half('ambient pass',contact);
  const filter=material('bilateral',`varying coords:vec2f;
var contactMap:texture_2d<f32>;
var contactMapSampler:sampler;
`+shading.filter+`
@fragment fn main(input:FragmentInputs)->FragmentOutputs{
  fragmentOutputs.color=denoise(contactMap,contactMapSampler,input.coords,input.position.xy);
}`,[],['contactMap']);
  filter.setTexture('contactMap',raw);
  const smooth=half('filter pass',filter);
  const display=material('display',`varying coords:vec2f;
var distanceMap:texture_2d<f32>;
var sourceHDR:texture_2d<f32>;
var aoMap:texture_2d<f32>;
var aoMapSampler:sampler;
`+shading.display+`
@fragment fn main(input:FragmentInputs)->FragmentOutputs{
  fragmentOutputs.color=grade(sourceHDR,distanceMap,aoMap,aoMapSampler,input.coords,input.position.xy);
}`,[],['sourceHDR','distanceMap','aoMap'],screenVertex(''));
  const control=new Vector4(0,0,0,0);
  alloy.setVector4('control',control);
  alloy.setVector4('cameraAt',new Vector4(camera.position.x,camera.position.y,camera.position.z,1));
  alloy.setVector4('projectionX',new Vector4((2*height)/width,0,0,0));
  alloy.setVector4('projectionY',new Vector4(0,2,0,0));
  alloy.setVector4('projectionZ',new Vector4(0,0,0,.1));
  alloy.setVector4('projectionW',new Vector4(0,0,-1,7));
  for(const mat of [wall,contact]){
    mat.setVector4('cameraX',new Vector4(width/(height*2),0,0,width));
    mat.setVector4('cameraY',new Vector4(0,.5,0,height));
    mat.setVector4('cameraZ',new Vector4(0,0,-1,.1));
  }
  display.setTexture('sourceHDR',color);
  display.setTexture('distanceMap',distance);
  display.setTexture('aoMap',smooth);
  mesh.material=display;
  target.renderList=[geometry,mesh];
  target.setMaterialForRendering(mesh,wall);
  scene.customRenderTargets.push(target,raw,smooth);
  const draw=values=>{
    control.copyFromFloats(values[0],values[1],values[2],values[3]);
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  };
  await Promise.all([alloy.forceCompilationAsync(geometry,{useInstances:true}),...[wall,contact,filter,display].map(mat=>mat.forceCompilationAsync(mesh))]);
  draw([0,0,.48,1]);
  await scene.whenReadyAsync();
  draw([0,0,.48,1]);
  await device.queue.onSubmittedWorkDone();
  return {device,draw,hdr};
}
