import {join,resolve} from 'node:path';
import {compile,defaultRead} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {observe,resources} from '../orbit-peer/observe.mjs';
import {readFileSync} from 'node:fs';
import {build,observeWork,hash} from '../mesh-relief/build.mjs';
import {ROOT} from '../util.mjs';
import assert from 'node:assert/strict';

// Test the public opacity contract without altering generated shader text.
// All 72 placements already carry a unit alpha channel.
export function masked(shader=false){
  const entry=join(ROOT,'tests/mesh-relief/main.wl');
  const readFile=p=>{
    const source=defaultRead(p);
    if(resolve(p)!==resolve(entry))return source;
    assert.equal(source.split('glow:result').length,2);
    return source.replace('glow:result','glow:result,opacity:f.tint.w');
  };
  const c=compile(entry,{readFile,portable:true,verify:validate});
  assert.ok(c.proof.ok);
  assert.match(c.wgsl,/@builtin\(sample_mask\)/);
  if(shader)return c.wgsl;
  const trace=`<script>(${resources})();(${observe})();(${observeWork})();</script>`;
  return webPage(c).replace('<head>','<head>'+trace);
}

// The peer engines do not provide a sample-mask output in these material
// adapters. Use their exact uniform layout and unmodified native vertex
// pipeline. Only the fragment outputs are declared by this benchmark harness.
// This is NOT a stock-engine result or a timing path.
function output(id,active){
  const lighting=readFileSync(join(ROOT,'tests/mesh-relief/lighting.wgsl'),'utf8');
  const babylon=id==='babylon';
  const slots=babylon?[1,1,6]:[0,0,2];
  return `
    @group(${slots[0]}) @binding(${slots[1]}) var<uniform> u:array<vec4f,${slots[2]}>;
    ${lighting}
    struct Out{
      @location(0) color:vec4f,@location(1) range:vec4f,
      ${active?'@builtin(sample_mask) mask:u32,':''}
    }
    @fragment fn emit(@location(0) p:vec3f,
        @location(${babylon?1:2}) local:vec3f,
        @location(${babylon?2:1}) n:vec4f,
        @builtin(position) at:vec4f)->Out{
      let radiance=lighting(p,n,local,u[0],u[${slots[2]-1}]);
      let z=clamp(1./max(.000016,at.w),0.,62000.);
      return Out(radiance,vec4f(floor(z),fract(z),0.,0.)${active?',0xffffffffu':''});
    }`;
}
export function outputContract(code){
  const dev=GPUDevice.prototype;
  globalThis.contractCount=0;
  for(const key of ['createRenderPipeline','createRenderPipelineAsync']){
    const call=dev[key];
    dev[key]=function(spec){
      const list=spec.fragment?.targets;
      if(list?.length===2&&list[0].format==='rg11b10ufloat'&&list[1].format==='rg16float'&&
        spec.multisample?.count===4&&spec.depthStencil?.depthWriteEnabled){
        const module=this.createShaderModule({code});
        const fragment={...spec.fragment,entryPoint:'emit',module};
        spec={...spec,fragment};contractCount++;
      }
      return call.call(this,spec);
    };
  }
}
const full=masked();
export function compose(w,check,mode){
  assert.ok(check&&['opaque','control','native'].includes(mode));
  const {pages,info}=build(w,true);
  if(mode==='native')return {pages,info};
  const active=mode==='opaque';
  if(active)pages.world=full;
  const contracts=[];
  for(const id of ['babylon','three']){
    const shader=output(id,active);
    const script=`<script>(${outputContract})(${JSON.stringify(shader)});</script>`;
    pages[id]=pages[id].replace('<head>','<head>'+script);
    contracts.push([id,hash(shader)]);
  }
  return {pages,info:{base:info,mode,contracts,pages:Object.entries(pages).map(([k,v])=>[k,hash(v)])}};
}
