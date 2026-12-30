// CLI and validation host for the same compute runtime used in compiled pages.
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './chrome.mjs';
import {createCompute} from '../runtime/compute.js';
import {gpuPrograms} from '../runtime/programs.js';

async function run(plan){
  const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
  if(!adapter||adapter.info.isFallbackAdapter)throw Error('Hardware WebGPU required');
  const device=await adapter.requestDevice();
  const errors=[];
  device.addEventListener('uncapturederror',e=>errors.push(e.error.message));
  try{
    const info=await gpuPrograms(device).createShaderModule({code:plan.jobs[0].code}).getCompilationInfo();
    const invalid=info.messages.filter(m=>m.type==='error');
    if(invalid.length)throw Error(invalid.map(m=>m.lineNum+' '+m.message).join(' | '));
    const job=await createCompute(device,plan,null,false,[0]);
    try{
      job.write('atlas',new Float32Array(buffers[0].buffer));
      job.write('targets',new Float32Array(buffers[1].buffer));
      job.frame(0);
      const a=await job.read('dst');
      globalThis.answer=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
      const {vendor,architecture,isFallbackAdapter}=device.adapterInfo;
      return {vendor,architecture,isFallbackAdapter,agent:navigator.userAgent,errors,
        size:answer.byteLength,stats:job.stats};
    }finally{job.destroy();}
  }finally{device.destroy();}
}
export async function dispatchMap(plan,atlas,targets){
  const folder=mkdtempSync(join(tmpdir(),'wl-inverse-'));
  let browser;
  try{
    const path=join(folder,'compute.html');
    writeFileSync(path,'<!DOCTYPE html><meta charset="utf-8"><script>'+gpuPrograms+'\n'+createCompute+
      ';globalThis.compute='+run+';<\/script>');
    browser=await launch({width:320,height:180,developer:false});
    const p=await browser.page(pathToFileURL(path).href);
    try{
      if(!await p.until('typeof compute==="function"'))throw Error('Could not start WebGPU host');
      const stride=768*1024;
      await p.ev('globalThis.buffers=[];true');
      for(const a of [atlas,targets]){
        const bytes=Buffer.from(a.buffer,a.byteOffset,a.byteLength);
        await p.ev('buffers.push(new Uint8Array('+bytes.length+'))');
        for(let i=0;i<bytes.length;i+=stride){
          const b=bytes.subarray(i,i+stride).toString('base64');
          await p.ev('buffers.at(-1).set(Uint8Array.fromBase64("'+b+'"),'+i+');true');
        }
      }
      const info=await p.ev('compute('+JSON.stringify(plan)+')',120000);
      const errors=[...p.errors(),...info.errors];
      if(errors.length)throw Error('GPU validation failed '+JSON.stringify(errors));
      const words=new Float32Array(info.size/4),bytes=Buffer.from(words.buffer);
      for(let i=0;i<bytes.length;i+=stride){
        const s=await p.ev('answer.subarray('+i+','+(i+stride)+').toBase64()');
        if(bytes.write(s,i,'base64')!==Math.min(bytes.length-i,stride))throw Error('Truncated GPU response');
      }
      return {info,words};
    }finally{await p.close();}
  }finally{try{await browser?.close();}finally{rmSync(folder,{recursive:true,force:true});}}
}
