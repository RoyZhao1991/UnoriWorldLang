import {readFileSync} from 'node:fs';
import {resolve,join,sep} from 'node:path';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {launch} from '../browser.mjs';
import {resources,observe} from '../orbit-peer/observe.mjs';
import {controls,keys,ready} from '../orbit-peer/build.mjs';
import {drive,connect} from '../equation-orbit/babylon-drive.mjs';
import {three} from './three.mjs';

export const version='0.180.0',sequence=Array(7).fill(keys).flat();
const names=['drive','slope','residual','status','steps'];
const path=join(ROOT,'examples/equation-orbit/main.wl');
const shading=readFileSync(new URL('../equation-orbit/shared.wgsl',import.meta.url),'utf8');
const started=performance.now();
const compiled=compile(path,{portable:true,verify:validate});
assert.deepEqual(compiled.diags.json(),[]);
assert.ok(compiled.proof.ok&&!compiled.meta.universe.adaptive);
assert.deepEqual(compiled.report.equations.map(e=>[e.dimension,e.strategy]),[[1,'newton']]);
const html=webPage(compiled);
export const compileMs=performance.now()-started;
export function build(w,check){
  const observePage=check?'<script>('+resources+')();('+observe+')();('+passes+')();</script>':'';
  const world=html.replace('<head>','<head>'+observePage);
  const external='<!doctype html><html><head>'+observePage+'<style>body{margin:0}canvas{display:block}</style></head>'+
    '<body><canvas width="'+w+'" height="'+w*9/16+'"></canvas>'+
    '<script type="module">window.start=async()=> ('+connect+')(await ('+three+')('+w+','+w*9/16+','+
    JSON.stringify(shading)+'),'+drive+')</script></body></html>';
  const info={world:digest(world),three:digest(external),wasm:digest(compiled.wasm),source:digest(readFileSync(path)),
    formula:digest(shading),controls:digest(controls.toString()),driver:digest(drive.toString())};
  return {pages:{world,three:external},info};
}

export async function bind(id,p,w,start){
  const setup=await ready(id,p,w,start);
  setup.features=await p.ev(`(()=>{
    const initial=app.state;
    app.state=()=>[...initial(),...(globalThis.wl?${JSON.stringify(names)}.map(n=>wl.state('main.'+n)):app.motion)];
    return {enabled:[...app.device.features],interval:globalThis.wl?.renderer.gpuSampleInterval??null,
      revision:app.revision??null,timing:app.timing??null};
  })()`);
  return setup;
}

export async function session(width,pages,fn,{fitViewport=false}={}){
  const root=resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules','three');
  assert.equal(JSON.parse(readFileSync(join(root,'package.json'))).version,version);
  const server=createServer((req,res)=>{
    const key=new URL(req.url,'http://localhost').pathname.slice(1);
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    if(Object.hasOwn(pages,key)){
      res.setHeader('Content-Type','text/html;charset=utf-8');return res.end(pages[key]);
    }
    if(key.startsWith('three/build/')&&key.endsWith('.js')){
      const file=resolve(root,key.slice(6));
      if(file.startsWith(join(root,'build')+sep)){
        res.setHeader('Content-Type','application/javascript');
        try{return res.end(readFileSync(file));}catch{}
      }
    }
    res.writeHead(204);res.end();
  });
  const height=width*9/16;
  const browser=await launch({width,height,developer:false});
  try{
    await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
    await fn(async(id,visit)=>{
      const start=performance.now();
      const p=await browser.page('http://127.0.0.1:'+server.address().port+'/'+id+
        '?manual=1'+(fitViewport?'':'&size='+width+'x'+height)+'&quality=native');
      try{
        const result=await visit(p,start);
        assert.deepEqual(p.errors(),[]);
        return result;
      }catch(error){console.error(id,p.errors().slice(0,3));throw error;}
      finally{await p.close();}
    });
  }finally{server.close();await browser.close();}
}

// Only on correctness pages. Verify the attachments and actual draw counts
// every frame. A 4x texture allocation alone cannot establish per-pass MSAA.
function passes(){
  const views=new WeakMap(),proto=GPUTexture.prototype,create=proto.createView;
  proto.createView=function(...args){
    const v=create.apply(this,args);views.set(v,this);return v;
  };
  const cmd=GPUCommandEncoder.prototype,begin=cmd.beginRenderPass;
  const traces=new WeakMap(),rows=[];
  const describe=view=>{
    const t=views.get(view);
    return t?[t.format,t.width,t.height,t.sampleCount]:null;
  };
  cmd.beginRenderPass=function(descriptor){
    const encoder=begin.call(this,descriptor);
    const row={targets:descriptor.colorAttachments.map(a=>[describe(a.view),describe(a.resolveTarget)]),draws:[]};
    traces.set(encoder,row);rows.push(row);
    return encoder;
  };
  const draws=GPURenderPassEncoder.prototype;
  for(const method of ['draw','drawIndexed']){
    const submit=draws[method];
    draws[method]=function(vertices,instances=1,...args){
      traces.get(this).draws.push([vertices,instances]);
      return submit.call(this,vertices,instances,...args);
    };
  }
  globalThis.orbitPasses=()=>rows.splice(0);
}
