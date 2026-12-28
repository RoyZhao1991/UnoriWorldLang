// Official Three r180 renderer, scene traversal, materials, render target,
// resolve and display. The optical formula comes from the handwritten
// external reference, independent of the WorldLang compiler.
export async function three(width,height,shading){
  const T=await import('/three/build/three.webgpu.js');
  if(T.REVISION!=='180')throw Error('Expected Three.js r180');
  const canvas=document.querySelector('canvas');
  const renderer=new T.WebGPURenderer({canvas,alpha:false,antialias:false,depth:false,stencil:false,
    powerPreference:'high-performance'});
  // The display material already encodes sRGB. Avoid a second conversion.
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  renderer.toneMapping=T.NoToneMapping;
  await renderer.init();
  renderer.setSize(width,height,false);
  const {backend}=renderer,device=backend.device;
  if(!backend.isWebGPUBackend||device.adapterInfo.isFallbackAdapter||
     !device.features.has('rg11b10ufloat-renderable'))throw Error('Hardware WebGPU with packed HDR required');
  device.addEventListener('uncapturederror',e=>(globalThis.errs??=[]).push(e.error.message));
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const triangle=new T.BufferGeometry();
  triangle.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  triangle.setAttribute('uv',new T.Float32BufferAttribute([0,1,2,1,0,-1],2));
  const target=new T.RenderTarget(width,height,{
    type:T.UnsignedInt101111Type,format:T.RGBFormat,samples:4,
    minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false,
    depthBuffer:false,stencilBuffer:false,colorSpace:T.NoColorSpace
  });
  const {vec4,positionGeometry,uv,screenCoordinate,texture,uniform,wgsl,wgslFn}=T.TSL;
  function layer(fragment){
    const mat=new T.NodeMaterial();
    mat.depthTest=mat.depthWrite=mat.toneMapped=false;
    mat.side=T.DoubleSide;
    mat.vertexNode=vec4(positionGeometry,1);
    mat.fragmentNode=fragment;
    const scene=new T.Scene(),mesh=new T.Mesh(triangle,mat);
    mesh.frustumCulled=false;
    scene.add(mesh);
    return scene;
  }
  const clock=uniform(new T.Vector4());
  const cameraX=uniform(new T.Vector4(width/(2*height),0,0,width));
  const cameraY=uniform(new T.Vector4(0,.5,0,height));
  const cameraZ=uniform(new T.Vector4(0,0,-1,.1));
  const optics=wgsl('struct CameraBasis {cameraX:vec4f, cameraY:vec4f, cameraZ:vec4f}\n'+
    'var<private> uniforms:CameraBasis;\n'+shading);
  const cast=wgslFn(`fn shadeOrbit(coords:vec2f,control:vec4f,x:vec4f,y:vec4f,z:vec4f)->vec4f {
    uniforms=CameraBasis(x,y,z);
    return vec4f(gallery(coords,control),1.);
  }`,[optics]);
  const encode=wgslFn(`fn encode(sourceHDR:texture_2d<f32>,p:vec2f)->vec4f {
    var c=textureLoad(sourceHDR,vec2i(p),0).rgb;
    c=c/(1.+c);
    let s=select(1.055*pow(c,vec3f(1./2.4))-.055,c*12.92,c<vec3f(.0031308));
    let noise=fract(52.9829189*fract(dot(p,vec2f(.06711056,.00583715))));
    return vec4f(s+(noise-.5)/255.,1.);
  }`);
  const scene=layer(cast(uv(),clock,cameraX,cameraY,cameraZ));
  const display=layer(encode(texture(target.texture),screenCoordinate));
  function draw(controls){
    clock.value.fromArray(controls);
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    renderer.render(display,camera);
  }
  draw([0,0,.48,1]);draw([0,0,.48,1]);
  await device.queue.onSubmittedWorkDone();
  const hdr=backend.get(target.texture).texture;
  if(target.samples!==4||hdr.width!==width||hdr.height!==height||hdr.sampleCount!==1||
      hdr.format!=='rg11b10ufloat'||!(hdr.usage&GPUTextureUsage.COPY_SRC))
    throw Error('Three.js packed HDR resolve unavailable');
  return {device,draw,hdr,revision:T.REVISION,timing:backend.trackTimestamp};
}
