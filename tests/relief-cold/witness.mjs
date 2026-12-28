// Read every hardware-resolved distance and all four raw binary16 samples.
// Count every disagreement and save at most 256 examples for CPU checks.
import {join} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import assert from 'node:assert/strict';
import {shared} from './lighting.mjs';
import {bind,capture,peers,session,hash,keys} from '../mesh-relief/build.mjs';
import {passes,quality} from '../mesh-relief/verify.mjs';

function inspect(){
  const gp=GPUDevice.prototype,make=gp.createTexture;
  const view=GPUTexture.prototype.createView;
  const cp=GPUCommandEncoder.prototype,begin=cp.beginRenderPass;
  const ms=new WeakSet(),views=new WeakMap(),X=GPUTextureUsage;
  let current;
  gp.createTexture=function(t){
    if(t.format!=='rg16float'||t.sampleCount!==4)return make.call(this,t);
    const usage=(t.usage&~(X.TRANSIENT_ATTACHMENT??0))|X.TEXTURE_BINDING;
    const texture=make.call(this,{...t,usage});ms.add(texture);return texture;
  };
  GPUTexture.prototype.createView=function(...args){
    const v=view.apply(this,args);if(ms.has(this))views.set(v,this);return v;
  };
  cp.beginRenderPass=function(d){
    const z=d.colorAttachments[1];
    if(!z?.resolveTarget||!views.has(z.view))return begin.call(this,d);
    current=z;
    const colors=d.colorAttachments.slice();
    colors[1]={...z,storeOp:'store'};
    return begin.call(this,{...d,colorAttachments:colors});
  };
  const code=`
    @group(0) @binding(0) var taps:texture_multisampled_2d<f32>;
    @group(0) @binding(1) var value:texture_2d<f32>;
    struct Record{ count:atomic<u32>, rows:array<u32> }
    @group(0) @binding(2) var<storage,read_write> diff:Record;
    @compute @workgroup_size(8,8)
    fn compare(@builtin(global_invocation_id) i:vec3u){
      let size=textureDimensions(value);
      if(any(i.xy>=size)){return;}
      let p=vec2i(i.xy);
      let a=textureLoad(taps,p,0).rg;
      let b=textureLoad(taps,p,1).rg;
      let c=textureLoad(taps,p,2).rg;
      let d=textureLoad(taps,p,3).rg;
      let expected=pack2x16float(((a+b)+(c+d))*.25);
      let actual=pack2x16float(textureLoad(value,p,0).rg);
      if(actual!=expected){
        let k=7u*atomicAdd(&diff.count,1u);
        if(k+6u<arrayLength(&diff.rows)){
          diff.rows[k]=i.y*size.x+i.x;
          diff.rows[k+1]=pack2x16float(a);diff.rows[k+2]=pack2x16float(b);
          diff.rows[k+3]=pack2x16float(c);diff.rows[k+4]=pack2x16float(d);
          diff.rows[k+5]=expected;diff.rows[k+6]=actual;
        }
      }
    }`;
  globalThis.distanceWitness=async()=>{
    const dev=app.device,g=GPUBufferUsage;
    const {view,resolveTarget}=current,tex=views.get(view);
    const module=dev.createShaderModule({code});
    const pipe=dev.createComputePipeline({layout:'auto',compute:{module,entryPoint:'compare'}});
    const capacity=256;
    {
      const size=4*(1+7*capacity);
      const output=dev.createBuffer({size,usage:g.STORAGE|g.COPY_SRC});
      const host=dev.createBuffer({size,usage:g.MAP_READ|g.COPY_DST});
      try{
        const group=dev.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[
          {binding:0,resource:view},{binding:1,resource:resolveTarget},{binding:2,resource:{buffer:output}}
        ]});
        const e=dev.createCommandEncoder(),pass=e.beginComputePass();
        pass.setPipeline(pipe);pass.setBindGroup(0,group);
        pass.dispatchWorkgroups(Math.ceil(tex.width/8),Math.ceil(tex.height/8));
        pass.end();e.copyBufferToBuffer(output,0,host,0,size);dev.queue.submit([e.finish()]);
        await host.mapAsync(GPUMapMode.READ);
        const data=new Uint32Array(host.getMappedRange());
        const count=data[0];
        const rows=Array.from({length:Math.min(count,capacity)},(_,i)=>Array.from(data.slice(i*7+1,i*7+8)));
        return {count,rows:rows.sort((a,b)=>a[0]-b[0])};
      }finally{host.destroy();output.destroy();}
    }
  };
}

function decode(h){
  assert.ok(Number.isInteger(h)&&h>=0&&h<0x7c00);
  const e=h>>>10;
  return ((h&1023)+(e?1024:0))*2**(Math.max(1,e)-25);
}
function roundHalf(x){
  let a=0,b=0x7bff;
  assert.ok(x>=0&&x<=decode(b));
  while(b-a>1){
    const k=(a+b)>>>1;
    if(decode(k)>x)b=k;else a=k;
  }
  const d=x-decode(a),e=decode(b)-x;
  return d<e||d===e&&!(a&1)?a:b;
}
function check([i,a,b,c,d,expect,got]){
  assert.notEqual(expect,got);
  const f=Math.fround;
  let steps=0;
  for(const bit of [0,16]){
    const unpack=v=>(v>>>bit)&65535;
    const [u,v,x,y]=[a,b,c,d].map(n=>decode(unpack(n)));
    const ref=roundHalf(f(f(u+v)+f(x+y))*.25);
    assert.equal(ref,unpack(expect));
    steps=Math.max(steps,Math.abs(unpack(got)-ref));
  }
  return steps;
}
assert.equal(roundHalf((decode(1024)+decode(1025))*.5),1024);
assert.equal(roundHalf((decode(1025)+decode(1026))*.5),1026);

const [mode,dir=join(ROOT,'evidence/relief-cold')]=process.argv.slice(2);
assert.ok(['record','audit'].includes(mode));
for(const w of [1920,3840]){
  const {pages}=shared(w,true),input=keys.slice(0,4);
  const gate=await quality(w,false,dir,'shared',shared);
  const header={gate:hash(gate.data),probe:hash(inspect.toString()),input};
  const name=join(dir,'distance-'+w+'.json');
  if(mode==='record'){
    mkdirSync(dir,{recursive:true});assert.ok(!existsSync(name));
    const samples={};
    for(const id of peers)pages[id]=pages[id].replace('</head>',`<script>(${inspect})();</script></head>`);
    await session(w,pages,async open=>{
      for(const id of peers)await open(id,async(p,t)=>{
        const setup=await bind(id,p,w,t);
        assert.deepEqual(setup.device,gate.data.engines[id].device);
        await p.ev('work();true');
        const frames=[];
        for(const key of input){
          const frame=await capture(p,w,key);
          passes(w,id,await p.ev('work()'));
          const {count,rows}=await p.ev('distanceWitness()',30000);
          console.log(w,id,frames.length,count);
          frames.push({frame,count,rows});
        }
        const errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
        assert.deepEqual(errors,[]);
        samples[id]={setup,frames,errors};
      });
    },process.env.WL_PEER_MODULES);
    writeFileSync(name,JSON.stringify({header,samples,utc:new Date().toISOString()})+'\n',{flag:'wx'});
  }
  const saved=JSON.parse(readFileSync(name));assert.deepEqual(saved.header,header);
  for(const id of peers){
    const {setup,frames,errors}=saved.samples[id];
    assert.deepEqual(setup.device,gate.data.engines[id].device);assert.deepEqual(errors,[]);
    const checked=[];
    assert.equal(frames.length,input.length);
    for(const [i,{rows,frame,count}] of frames.entries()){
      assert.ok(count>=0&&count<=w*w*9/16&&rows.length===Math.min(256,count));
      const prev=gate.data.engines[id].frames[i];
      assert.deepEqual(frame.state,prev.state);
      let last=-1,steps=0;
      for(const row of rows){
        assert.ok(row.length===7&&row.every(n=>n===(n>>>0)));
        assert.ok(row[0]>last&&row[0]<w*w*9/16);last=row[0];
        steps=Math.max(steps,check(row));
      }
      checked.push({count,examples:rows.length,steps,hdr:frame.hdr===prev.hdr,rgba:frame.rgba===prev.rgba});
    }
    console.log(JSON.stringify({w,id,checked}));
  }
}
