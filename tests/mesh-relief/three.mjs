// Native Three.js render targets, instanced geometry, shader material graph
// and full-screen post effects. Only the peer math is shared with Babylon.
export async function three(width,height,shade,grid){
  const T=await import('/three/build/three.webgpu.js');
  if(T.REVISION!=='180')throw Error('Expected Three r180');
  const canvas=document.querySelector('canvas');
  const renderer=new T.WebGPURenderer({canvas,alpha:false,antialias:false,depth:false,stencil:false,
    powerPreference:'high-performance'});
  renderer.outputColorSpace=T.LinearSRGBColorSpace;
  renderer.toneMapping=T.NoToneMapping;
  await renderer.init();
  renderer.setSize(width,height,false);
  renderer.setClearDepth(0);
  const {backend}=renderer,device=backend.device;
  if(!backend.isWebGPUBackend||device.adapterInfo.isFallbackAdapter||
      !device.features.has('rg11b10ufloat-renderable'))throw Error('Packed hardware HDR unavailable');
  device.addEventListener('uncapturederror',e=>(globalThis.errs??=[]).push(e.error.message));
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const tri=new T.BufferGeometry();
  tri.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  tri.setAttribute('uv',new T.Float32BufferAttribute([0,1,2,1,0,-1],2));
  const flags={minFilter:T.NearestFilter,magFilter:T.NearestFilter,generateMipmaps:false,
    depthBuffer:true,stencilBuffer:false,colorSpace:T.NoColorSpace};
  const depth=new T.DepthTexture(width,height,T.FloatType);
  const target=new T.RenderTarget(width,height,{...flags,count:2,samples:4,
    type:T.UnsignedInt101111Type,format:T.RGBFormat,depthTexture:depth});
  target.textures[1].format=T.RGFormat;
  target.textures[1].type=T.HalfFloatType;
  const half=()=>new T.RenderTarget(width/2,height/2,{...flags,
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false,
    type:T.HalfFloatType,format:T.RGFormat});
  const raw=half(),smooth=half();
  const {attribute,vec4,texture,positionGeometry,uv,varying,wgsl,wgslFn,uniform,outputStruct,
    screenCoordinate,sampler}=T.TSL;
  const vector=(...x)=>uniform(new T.Vector4(...x));
  const clock=vector(0,0,0,0);
  const cameraX=vector(width/(2*height),0,0,width),cameraY=vector(0,.5,0,height),cameraZ=vector(0,0,-1,.1);
  const image=(scene,geometry,vertex,fragment,depthTest=false,depthWrite=false)=>{
    const mat=new T.NodeMaterial();
    mat.toneMapped=false;mat.side=T.DoubleSide;
    mat.depthTest=depthTest;mat.depthWrite=depthWrite;
    mat.depthFunc=depthWrite?T.GreaterDepth:T.GreaterEqualDepth;
    mat.vertexNode=vertex;mat.fragmentNode=fragment;
    const mesh=new T.Mesh(geometry,mat);
    mesh.frustumCulled=false;mesh.renderOrder=scene.children.length;
    scene.add(mesh);
    return scene;
  };
  const main=new T.Scene();
  // In r180 Background writes depthClearValue but WebGPUBackend reads
  // clearDepthValue. Keep the engine's configured reversed-Z clear value.
  main.onBeforeRender=r=>{r._currentRenderContext.clearDepthValue=r.getClearDepth();};
  const {points,indices,count}=grid();
  const mesh=new T.InstancedBufferGeometry();
  mesh.setAttribute('position',new T.BufferAttribute(points,3));
  mesh.setIndex(new T.BufferAttribute(indices,1));
  mesh.setAttribute('channel',new T.InstancedBufferAttribute(Float32Array.from({length:count},(_,i)=>i),1));
  mesh.instanceCount=count;
  const field=wgsl(shade.field);
  const index=T.TSL.float(T.TSL.instanceIndex),pt=positionGeometry;
  const form=wgslFn('fn pointOf(uv:vec2f,id:f32,c:vec4f)->vec3f{return profile(uv,id,c).point;}',[field]);
  const frame=wgslFn('fn frameOf(uv:vec2f,id:f32,c:vec4f)->vec4f{return vec4f(profile(uv,id,c).normal,id);}',[field]);
  const project=wgslFn(`fn clip(p:vec3f,x:vec4f,y:vec4f,z:vec4f,w:vec4f)->vec4f{
    return projectStrip(p,x,y,z,w);
  }`,[field]);
  const position=form(pt.xy,index,clock),attr=frame(pt.xy,index,clock);
  const clip=project(position,vector(2*height/width,0,0,0),vector(0,2,0,0),vector(0,0,0,.1),vector(0,0,-1,7));
  const shadeTile=wgslFn(`fn shadeTile(p:vec3f,a:vec4f,v:vec3f,c:vec4f,e:vec4f)->vec4f{
    return lighting(p,a,v,c,e);
  }`,[wgsl(shade.lighting)]);
  const light=shadeTile(varying(position),varying(attr),varying(pt),clock,vector(0,0,7,1));
  class FragmentW extends T.Node {
    constructor(){super('float');}
    generate(builder){return builder.getBuiltin('position','fragCoord','vec4<f32>')+'.w';}
  }
  const distance=wgslFn(`fn depthPair(w:f32)->vec4f{
    let d=clamp(1./max(.000016,w),0.,62000.);
    return vec4f(floor(d),fract(d),0.,0.);
  }`)(new FragmentW());
  image(main,mesh,clip,outputStruct(light,distance),true,true);
  const screen=vec4(positionGeometry,1);
  const sky=wgslFn(shade.sky)(uv(),cameraX,cameraY,cameraZ);
  image(main,tri,screen,outputStruct(sky,vec4(62016,0,0,0)),true,false);
  const depths=texture(target.textures[1]);
  const contact=wgslFn(`fn sampleAO(dist:texture_2d<f32>,uv:vec2f,p:vec2f,h:vec4f,v:vec4f,z:vec4f)->vec4f{
    return contact(dist,uv,p,h,v,z);
  }`,[wgsl(shade.contact)]);
  const ao=image(new T.Scene(),tri,screen,contact(depths,uv(),screenCoordinate,cameraX,cameraY,cameraZ));
  const blur=image(new T.Scene(),tri,screen,wgslFn(shade.filter)(texture(raw.texture),sampler(raw.texture),uv(),screenCoordinate));
  const display=image(new T.Scene(),tri,screen,wgslFn(shade.display)(texture(target.texture),depths,
    texture(smooth.texture),sampler(smooth.texture),uv(),screenCoordinate));
  function draw(values){
    clock.value.fromArray(values);
    renderer.setRenderTarget(target);renderer.render(main,camera);
    renderer.setRenderTarget(raw);renderer.render(ao,camera);
    renderer.setRenderTarget(smooth);renderer.render(blur,camera);
    renderer.setRenderTarget(null);renderer.render(display,camera);
  }
  draw([0,0,.48,1]);draw([0,0,.48,1]);
  await device.queue.onSubmittedWorkDone();
  const hdr=backend.get(target.texture).texture;
  if(hdr?.format!=='rg11b10ufloat'||!(hdr.usage&GPUTextureUsage.COPY_SRC))throw Error('Missing Three packed HDR');
  return {device,draw,hdr,revision:T.REVISION,timing:backend.trackTimestamp};
}
