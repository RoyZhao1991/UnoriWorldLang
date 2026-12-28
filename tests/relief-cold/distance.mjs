// Diagnostic only. Keep hardware resolve and recompute both components of
// the resolved view distance using the same four stored MSAA samples. Round
// only once, explicitly, at the final requested half-float precision.
import {shared} from './lighting.mjs';
import {hash} from '../mesh-relief/build.mjs';

const combine=`
  @group(0) @binding(0) var layer:texture_multisampled_2d<f32>;
  @vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
    let p=vec2u((i<<1u)&2u,i&2u);
    return vec4f(vec2f(p)*2.-1.,0.,1.);
  }
  @fragment fn fs(@builtin(position) point:vec4f)->@location(0) vec4f{
    let p=vec2i(point.xy);
    let even=textureLoad(layer,p,0).rg+textureLoad(layer,p,1).rg;
    let odd=textureLoad(layer,p,2).rg+textureLoad(layer,p,3).rg;
    let result=pack2x16float((even+odd)*.25);
    return vec4f(unpack2x16float(result),0.,0.);
  }`;
function distancePass(code){
  const dev=GPUDevice.prototype,make=dev.createTexture;
  const tex=GPUTexture.prototype,view=tex.createView;
  const cmd=GPUCommandEncoder.prototype,begin=cmd.beginRenderPass;
  const sources=new WeakMap(),groups=new WeakMap();
  dev.createTexture=function(desc){
    if(desc.format!=='rg16float'||desc.sampleCount!==4)return make.call(this,desc);
    const T=GPUTextureUsage,usage=(desc.usage&~(T.TRANSIENT_ATTACHMENT??0))|T.TEXTURE_BINDING;
    const t=make.call(this,{...desc,usage});
    const module=this.createShaderModule({code});
    const pipe=this.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'vs'},
      fragment:{module,entryPoint:'fs',targets:[{format:'rg16float'}]}});
    sources.set(t,{device:this,pipe});return t;
  };
  tex.createView=function(...args){
    const v=view.apply(this,args);
    if(sources.has(this)){
      const {device,pipe}=sources.get(this);
      const binding=device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:v}]});
      groups.set(v,{pipe,binding});
    }
    return v;
  };
  cmd.beginRenderPass=function(desc){
    const z=desc.colorAttachments[1],resource=groups.get(z?.view);
    if(!resource||!z.resolveTarget||!desc.depthStencilAttachment)return begin.call(this,desc);
    const colors=desc.colorAttachments.slice();
    colors[1]={...z,storeOp:'store'};
    const main=begin.call(this,{...desc,colorAttachments:colors});
    const end=main.end.bind(main);
    main.end=()=>{
      end();
      const pass=begin.call(this,{colorAttachments:[{view:z.resolveTarget,loadOp:'clear',storeOp:'store'}]});
      pass.setPipeline(resource.pipe);
      pass.setBindGroup(0,resource.binding);
      pass.draw(3);pass.end();
    };
    return main;
  };
}
export function resolved(w,check){
  const {pages,info}=shared(w,check);
  const script=`<script>(${distancePass})(${JSON.stringify(combine)})</script>`;
  for(const key of Object.keys(pages)){
    if(!pages[key].includes('</head>'))throw Error('Missing page header');
    pages[key]=pages[key].replace('</head>',script+'</head>');
  }
  return {pages,info:{...info,mode:'resolved',distancePass:true,output:hash(pages)}};
}
