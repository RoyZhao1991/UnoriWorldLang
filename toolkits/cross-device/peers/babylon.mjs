// Standalone Babylon host adapted from orbit-peer. Only the ray material
// uses flat varyings. The second pass continues to use the display vertex.
export async function babylon(width,height,shading){
  const [
    {WebGPUEngine},{Constants},{Scene},{FreeCamera},{Vector3,Vector4},
    {Mesh},{ShaderMaterial},{RenderTargetTexture}
  ]=await Promise.all([
    import('@babylonjs/core/Engines/webgpuEngine.js'),
    import('@babylonjs/core/Engines/constants.js'),
    import('@babylonjs/core/scene.js'),
    import('@babylonjs/core/Cameras/freeCamera.js'),
    import('@babylonjs/core/Maths/math.vector.js'),
    import('@babylonjs/core/Meshes/mesh.js'),
    import('@babylonjs/core/Materials/shaderMaterial.js'),
    import('@babylonjs/core/Materials/Textures/renderTargetTexture.js')
  ]);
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
  const scene=new Scene(engine);
  const camera=new FreeCamera('eye',new Vector3(0,0,-2),scene);
  camera.setTarget(Vector3.Zero());
  scene.activeCamera=camera;
  const mesh=new Mesh('screen',scene);
  mesh.setVerticesData('position',[-1,-1,0, 3,-1,0, -1,3,0]);
  mesh.setIndices([0,1,2]);
  mesh.alwaysSelectAsActiveMesh=true;
  const target=new RenderTargetTexture('gallery',{width,height},scene,{
    type:Constants.TEXTURETYPE_UNSIGNED_INT_10F_11F_11F_REV,format:Constants.TEXTUREFORMAT_RGBA,
    generateMipMaps:false,generateDepthBuffer:false,generateStencilBuffer:false,samples:4,
    samplingMode:Constants.TEXTURE_NEAREST_SAMPLINGMODE,useSRGBBuffer:false,gammaSpace:false
  });
  if(target.samples!==4)throw Error('Babylon MSAA unavailable');
  const hdr=target.getInternalTexture()._hardwareTexture.underlyingResource;
  if(hdr.format!=='rg11b10ufloat'||hdr.sampleCount!==1||hdr.width!==width||hdr.height!==height||
      !(hdr.usage&GPUTextureUsage.COPY_SRC))throw Error('unexpected Babylon HDR attachment');
  const vertex=ray=>`${ray?shading.pre:""}attribute position:vec3f;
varying coords:vec2f;
@vertex fn main(input:VertexInputs)->FragmentInputs {
  ${ray?shading.setPose:""}
  vertexOutputs.coords=input.position.xy*vec2f(.5,-.5)+.5;
  vertexOutputs.position=vec4f(input.position.x,-input.position.y,0.,1.);
}`;
  function material(name,fragmentSource,uniforms,samplers){
    const mat=new ShaderMaterial(name,scene,{vertexSource:vertex(name==='ray'),fragmentSource},{
      attributes:['position'],uniforms,samplers,shaderLanguage:1
    });
    mat.backFaceCulling=false;
    mat.disableDepthWrite=true;
    return mat;
  }
  // input.position is the WebGPU builtin, with its origin at top left.
  const ray=material('ray',`uniform control:vec4f;
uniform cameraX:vec4f;
uniform cameraY:vec4f;
uniform cameraZ:vec4f;
varying coords:vec2f;
${shading.fragment}
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  ${shading.copy}
  fragmentOutputs.color=vec4f(drawB(input.coords),1.);
}`,['control','cameraX','cameraY','cameraZ'],[]);
  const display=material('display',`var sourceHDR:texture_2d<f32>;
varying coords:vec2f;
fn ign(p:vec2f)->f32 {return fract(52.9829189*fract(dot(p,vec2f(0.06711056,0.00583715))));}
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  var c=textureLoad(sourceHDR,vec2i(input.position.xy),0).rgb;
  c=c/(1.0+c);
  let s=select(1.055*pow(c,vec3f(1.0/2.4))-0.055,c*12.92,c<vec3f(0.0031308));
  fragmentOutputs.color=vec4f(s+(ign(input.position.xy)-0.5)/255.0,1.0);
}`,[],['sourceHDR']);
  const control=new Vector4(0,0,0,0);
  ray.setVector4('control',control);
  ray.setVector4('cameraX',new Vector4(width/(height*2),0,0,width));
  ray.setVector4('cameraY',new Vector4(0,.5,0,height));
  ray.setVector4('cameraZ',new Vector4(0,0,-1,.1));
  display.setTexture('sourceHDR',target);
  mesh.material=display;
  target.renderList=[mesh];
  target.setMaterialForRendering(mesh,ray);
  scene.customRenderTargets.push(target);
  const draw=values=>{
    control.copyFromFloats(values[0],values[1],values[2],values[3]);
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  };
  await Promise.all([ray.forceCompilationAsync(mesh),display.forceCompilationAsync(mesh)]);
  draw([0,0,.48,1]);
  await scene.whenReadyAsync();
  if(shading.frozen){
    mesh.freezeWorldMatrix();
    scene.skipPointerMovePicking=true;
    scene.autoClear=false;
    scene.autoClearDepthAndStencil=false;
  }
  draw([0,0,.48,1]);
  await device.queue.onSubmittedWorkDone();
  return {device,draw,hdr};
}
