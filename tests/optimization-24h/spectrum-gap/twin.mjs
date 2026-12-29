// One rasterization, two resolves. Keep the original resolved image as a
// control when switching which of the two textures downstream AO consumes.
export function twin(code,consumeExplicit){
  const dev=GPUDevice.prototype,make=dev.createTexture;
  const tex=GPUTexture.prototype,view=tex.createView;
  const cmd=GPUCommandEncoder.prototype,begin=cmd.beginRenderPass;
  const sources=new WeakMap(),groups=new WeakMap();
  dev.createTexture=function(desc){
    if(desc.format!=='rg16float'||desc.sampleCount!==4)return make.call(this,desc);
    const T=GPUTextureUsage,usage=(desc.usage&~(T.TRANSIENT_ATTACHMENT??0))|T.TEXTURE_BINDING;
    const t=make.call(this,{...desc,usage});
    const scratch=make.call(this,{format:'rg16float',size:[t.width,t.height],usage:T.TEXTURE_BINDING|T.COPY_SRC|T.RENDER_ATTACHMENT});
    const module=this.createShaderModule({code});
    const pipe=this.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'vs'},
      fragment:{module,entryPoint:'fs',targets:[{format:'rg16float'}]}});
    sources.set(t,{device:this,pipe,scratch});return t;
  };
  tex.createView=function(...args){
    const v=view.apply(this,args);
    if(sources.has(this)){
      const {device,pipe,scratch}=sources.get(this);
      const binding=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:v}]});
      groups.set(v,{pipe,binding,scratch,scratchView:scratch.createView()});
    }
    return v;
  };
  cmd.beginRenderPass=function(desc){
    const z=desc.colorAttachments[1],resource=groups.get(z?.view);
    if(!resource||!z.resolveTarget||!desc.depthStencilAttachment)return begin.call(this,desc);
    const colors=desc.colorAttachments.slice();
    const hw=consumeExplicit?resource.scratchView:z.resolveTarget;
    const explicit=consumeExplicit?z.resolveTarget:resource.scratchView;
    colors[1]={...z,resolveTarget:hw,storeOp:'store'};
    const main=begin.call(this,{...desc,colorAttachments:colors}),end=main.end.bind(main);
    main.end=()=>{
      end();
      const pass=begin.call(this,{colorAttachments:[{view:explicit,loadOp:'clear',storeOp:'store'}]});
      pass.setPipeline(resource.pipe);pass.setBindGroup(0,resource.binding);pass.draw(3);pass.end();
      globalThis.alternateDistance=resource.scratch;
    };
    return main;
  };
}
