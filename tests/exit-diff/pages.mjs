import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {ROOT} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {focus} from '../focus.mjs';
import {webPage} from '../../src/web.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {input} from '../equation/field.mjs';
import {observe,capture} from '../triptych-frame/observe.mjs';
import {audit} from '../triptych-frame/check.mjs';

const install='('+resources+')();('+observe+')()';
const folders={solved:'triptych-solved',derived:'optical-exit'};
export function program(w,id,candidate){
  const h=w*9/16;
  const file=join(candidate?.folder??join(ROOT,'evidence',folders[id]),'quality-'+w+'.json');
  const q=JSON.parse(readFileSync(file));
  const entry=candidate?.entry??join(ROOT,'tests/triptych-frame',id,'main.wl');
  const code=readFileSync(entry,'utf8').replace('const H:i32=1080','const H:i32='+h);
  const c=focus(code,{entry});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&c.meta.compute.viewInputs);
  const page=webPage(c),{header}=q;
  assert.equal(header.w,w);
  assert.equal(header.h,h);
  assert.equal(header.raySunPaths,9);
  assert.equal(header.solarSearch,'inverse+guided');
  assert.equal(header.instrumentation,digest(install+capture.toString()+input.toString()));
  assert.equal(header.program.source,digest(code));
  assert.equal(header.program.page,digest(page));
  assert.equal(header.program.wasm,digest(c.wasm));
  if(id==='derived'){
    assert.deepEqual(header.program.model,c.report.opticalModels[0]);
    assert.equal(header.program.module,digest(readFileSync(join(ROOT,'tests/optical-exit/cobalt.wl'))));
  }
  audit(q,header);
  return {id,w,h,page,q,archive:digest(JSON.stringify(q))};
}

// Keep the exact buffer borrowed by the existing observer, immediately
// before destruction. At this point it has normalized the BGRA swizzle
// and computed both full-plane hashes. No extra pass or GPU copy is added.
function retain(bytes){
  const proto=GPUBuffer.prototype,get=proto.getMappedRange,end=proto.destroy;
  let active,raw;
  proto.getMappedRange=function(...args){
    const data=get.apply(this,args);
    if(globalThis.keepPlanes&&data.byteLength===bytes){
      if(active)throw Error('Ambiguous readback');
      active=this;raw=data;
    }
    return data;
  };
  proto.destroy=function(...args){
    if(this===active){
      globalThis.frameBytes=new Uint8Array(raw).slice();
      active=null;raw=null;
    }
    return end.apply(this,args);
  };
}

async function read(tab,bytes){
  assert.equal(await tab.ev('frameBytes.length'),bytes);
  // Keep CDP messages below the same size as src/chrome.mjs. Bound the
  // number of pending requests and discard bytes before the next frame.
  const stride=393216,window=8;
  const data=Buffer.allocUnsafe(bytes);
  for(let i=0;i<bytes;i+=stride*window){
    const batch=[];
    for(let j=i;j<Math.min(i+stride*window,bytes);j+=stride){
      const end=Math.min(bytes,j+stride);
      batch.push(tab.ev('frameBytes.subarray('+j+','+end+').toBase64()',60000).then(text=>{
        assert.equal(data.write(text,j,end-j,'base64'),end-j);
      }));
    }
    await Promise.all(batch);
  }
  await tab.ev('globalThis.keepPlanes=false;globalThis.frameBytes=null;true');
  return data;
}

export async function collect({id,w,h,q,page},consume){
  const dir=mkdtempSync(join(tmpdir(),'exit-diff-')),file=join(dir,'check.html');
  let browser;
  try{
    writeFileSync(file,page);
    browser=await launch({width:w,height:h,developer:false});
    const p=await browser.page('about:blank');
    try{
      await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:install+';('+retain+')('+w*h*12+');'});
      const url=pathToFileURL(file).href+'?manual=1&size='+w+'x'+h+'&quality=native';
      assert.ok(!(await p.cdp('Page.navigate',{url})).errorText);
      await p.ready(120000);
      const setup=await p.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent})');
      assert.deepEqual(setup.adapter,q.setup.adapter);assert.equal(setup.agent,q.setup.agent);
      const seen=new Set();
      for(const [i,e] of q.header.steps.entries()){
        const {energy,...expected}=q.frames[i];
        const keep=!seen.has(expected.phase);
        assert.equal(!!energy,keep);
        seen.add(expected.phase);
        await input(p,e,w);
        const {saved,...row}=await p.ev('globalThis.keepPlanes='+keep+';('+capture+')('+w+','+e.ticks+',[])',150000);
        assert.equal(saved,'');
        assert.deepEqual(row,expected,'Mismatch in '+id+' at sample '+i);
        if(!keep)continue;
        const data=await read(p,w*h*12);
        assert.equal(digest(data.subarray(0,w*h*8)),expected.hdr);
        assert.equal(digest(data.subarray(w*h*8)),expected.rgba);
        await consume(i,data);
        console.log(w,id,i,row.phase,row.hdr.slice(0,10),row.rgba.slice(0,10));
      }
      assert.equal(seen.size,6);
      assert.deepEqual(p.errors(),[]);
    }finally{await p.close();}
  }finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
}

export const observer=digest(retain.toString()+read.toString()+collect.toString());
