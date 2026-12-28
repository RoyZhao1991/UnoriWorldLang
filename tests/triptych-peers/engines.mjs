// Official renderer + compute APIs. Derived from the two existing orbit peers.
export async function babylon(spec){
  const {buffers,programs,w:width,h:height,n}=spec;
  const [
    {WebGPUEngine},{Constants},{Scene},{FreeCamera},{Vector3,Vector4},
    {Mesh},{ShaderMaterial},{RenderTargetTexture},{ComputeShader},{StorageBuffer}
  ]=await Promise.all([
    import('/@babylonjs/core/Engines/webgpuEngine.js'),
    import('/@babylonjs/core/Engines/constants.js'),
    import('/@babylonjs/core/scene.js'),
    import('/@babylonjs/core/Cameras/freeCamera.js'),
    import('/@babylonjs/core/Maths/math.vector.js'),
    import('/@babylonjs/core/Meshes/mesh.js'),
    import('/@babylonjs/core/Materials/shaderMaterial.js'),
    import('/@babylonjs/core/Materials/Textures/renderTargetTexture.js'),
    import('/@babylonjs/core/Compute/computeShader.js'),
    import('/@babylonjs/core/Buffers/storageBuffer.js'),
    import('/@babylonjs/core/Engines/WebGPU/Extensions/engine.computeShader.js')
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
  const vertexSource=`attribute position:vec3f;
varying coords:vec2f;
@vertex fn main(input:VertexInputs)->FragmentInputs {
  vertexOutputs.coords=input.position.xy*vec2f(.5,-.5)+.5;
  vertexOutputs.position=vec4f(input.position.x,-input.position.y,0.,1.);
}`;
  function material(name,fragmentSource,uniforms,samplers){
    const mat=new ShaderMaterial(name,scene,{vertexSource,fragmentSource},{
      attributes:['position'],uniforms,samplers,shaderLanguage:1
    });
    mat.backFaceCulling=false;
    mat.disableDepthWrite=true;
    return mat;
  }
  const store={};
  for(const [k,x] of Object.entries(buffers))store[k]=new StorageBuffer(engine,x.count*x.width*4,undefined,k);
  const jobs=programs.map(({name,args,names,code,rate,groups})=>{
    const bindingsMapping=Object.fromEntries(names.map((k,i)=>[k,{group:0,binding:i+1}]));
    const m=new ComputeShader(name,engine,{computeSource:code},{entryPoint:'run',bindingsMapping});
    args.forEach((k,i)=>m.setStorageBuffer(names[i],store[k]));
    return {rate,dispatch(){
      if(!m.dispatch(groups,1,1))throw Error('Babylon compute '+name);
      m.fastMode=true;
    },m};
  });
  const ray=material('receiver',`
var<storage,read> lightA:array<vec4f>;
var<storage,read> lightB:array<vec4f>;
var<storage,read> lightC:array<vec4f>;
var<storage,read> lightD:array<vec4f>;
varying coords:vec2f;
@fragment fn main(input:FragmentInputs)->FragmentOutputs{
  let p=vec2u(input.coords*vec2f(${width}.,${height}.));
  let i=p.x+p.y*${width}u;
  var c:vec4f;
  if(i<${n}u){c=lightA[i];}
  else if(i<${2*n}u){c=lightB[i-${n}u];}
  else if(i<${3*n}u){c=lightC[i-${2*n}u];}
  else{c=lightD[i-${3*n}u];}
  fragmentOutputs.color=vec4f(c.xyz,1.);
}`,[],[]);
  for(const k of ['lightA','lightB','lightC','lightD'])ray.setStorageBuffer(k,store[k]);
  const display=material('display',`var sourceHDR:texture_2d<f32>;
varying coords:vec2f;
fn ign(p:vec2f)->f32 {return fract(52.9829189*fract(dot(p,vec2f(0.06711056,0.00583715))));}
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  var c=textureLoad(sourceHDR,vec2i(input.position.xy),0).rgb;
  c=c/(1.0+c);
  let s=select(1.055*pow(c,vec3f(1.0/2.4))-0.055,c*12.92,c<vec3f(0.0031308));
  fragmentOutputs.color=vec4f(s+(ign(input.position.xy)-0.5)/255.0,1.0);
}`,[],['sourceHDR']);
  display.setTexture('sourceHDR',target);
  mesh.material=display;
  target.renderList=[mesh];
  target.setMaterialForRendering(mesh,ray);
  scene.customRenderTargets.push(target);
  const deadline=performance.now()+60000;
  while(!jobs.every(j=>j.m.isReady())){
    if(performance.now()>deadline)throw Error('Babylon compute timeout');
    await new Promise(ok=>setTimeout(ok,5));
  }
  await Promise.all([ray.forceCompilationAsync(mesh),display.forceCompilationAsync(mesh)]);
  for(const j of jobs)if(j.rate==='start')j.dispatch();
  engine.flushFramebuffer();
  return {device,version:WebGPUEngine.Version,hdr,
    draw(table,t){
      store.$inverse0.update(table);store.timeValue.update(t);
      engine.beginFrame();
      for(const j of jobs)if(j.rate==='frame')j.dispatch();
      engine.flushFramebuffer();
      scene.render();
      engine.endFrame();
    },
    async read(k){
      const {count,width}=buffers[k];
      return await store[k].read(0,count*width*4,new Float32Array(count*width),true);
    }};
}

export async function three(spec){
  const {buffers,programs,w:width,h:height,n}=spec;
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
  const store={};
  for(const [k,x] of Object.entries(buffers))store[k]=new T.StorageBufferAttribute(x.count,x.width);
  const node=(k,name,read=true)=>{
    const b=store[k],s=T.TSL.storage(b,b.itemSize===4?'vec4':'float',b.count).setName(name);
    return read?s.toReadOnly():s;
  };
  const jobs=programs.map(({args,rate,groups,lib,entry})=>{
    const storage=args.map((k,i)=>node(k,'wlData'+i,i!==0));
    const run=wgslFn(entry,[wgsl(lib,storage)]);
    return {rate,kernel:T.TSL.compute(run(T.TSL.globalId),groups*64,[64])};
  });
  const light=['lightA','lightB','lightC','lightD'].map(k=>node(k,k));
  const cast=wgslFn(`fn receiver(coords:vec2f)->vec4f {
    let p=vec2u(coords*vec2f(${width}.,${height}.));
    let i=p.x+p.y*${width}u;
    var c:vec4f;
    if(i<${n}u){c=lightA.value[i];}
    else if(i<${2*n}u){c=lightB.value[i-${n}u];}
    else if(i<${3*n}u){c=lightC.value[i-${2*n}u];}
    else{c=lightD.value[i-${3*n}u];}
    return vec4f(c.xyz,1.);
  }`,light);
  const encode=wgslFn(`fn encode(sourceHDR:texture_2d<f32>,p:vec2f)->vec4f {
    var c=textureLoad(sourceHDR,vec2i(p),0).rgb;
    c=c/(1.+c);
    let s=select(1.055*pow(c,vec3f(1./2.4))-.055,c*12.92,c<vec3f(.0031308));
    let noise=fract(52.9829189*fract(dot(p,vec2f(.06711056,.00583715))));
    return vec4f(s+(noise-.5)/255.,1.);
  }`);
  const scene=layer(cast(uv()));
  const display=layer(encode(texture(target.texture),screenCoordinate));
  for(const j of jobs)if(j.rate==='start')renderer.compute(j.kernel);
  return {device,version:T.REVISION,get hdr(){return backend.get(target.texture).texture;},
    draw(table,t){
      for(const [b,a] of [[store.$inverse0,table],[store.timeValue,t]]){
        b.array.set(a);b.addUpdateRange(0,a.length);b.needsUpdate=true;
      }
      for(const j of jobs)if(j.rate==='frame')renderer.compute(j.kernel);
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      renderer.render(display,camera);
    },
    async read(k){return new Float32Array(await renderer.getArrayBufferAsync(store[k]));}};
}
