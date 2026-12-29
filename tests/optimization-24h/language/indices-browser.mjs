// Exercise the public presentation protocol before every readback.
// This comparison retains full native buffers. Timing runs use separate pages.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {launch} from '../../../src/chrome.mjs';
import {webPage} from '../../../src/web.mjs';
import {observe} from '../../orbit-peer/observe.mjs';
import {versions,model} from './indices.mjs';
import {root,sha,archive,base} from './source.mjs';

const cwd=mkdtempSync(join(tmpdir(),'wl-input-choices-'));
const digest=x=>sha(JSON.stringify(x));
const output=join(archive,'indices-browser.json');
function instrument(){
  const get=GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice=async function(...args){
    const d=await get.apply(this,args);
    const {vendor,architecture,device,description,isFallbackAdapter}=this.info;
    globalThis.adapter={vendor,architecture,device,description,isFallbackAdapter};
    return d;
  };
}

async function apply([action,args,id]){
  const {branch,revision,generation}=wl.io.state();
  const defs=wl.io.describe().capabilities.controls;
  const units=Object.fromEntries(Object.keys(args.changes??{}).map(name=>[name,defs[name]?.unit]));
  const result=wl.io.command({id,action,...args,branch,revision,generation,units,source:'user',expires:Date.now()+20000});
  wl.renderer.redraw();
  if(wl.step(4)||!wl.frame(0))throw Error('frame rejected');
  const {width,height}=document.querySelector('canvas');
  const image=await readOrbit(wl.renderer.device,width,height);
  const {values,outputs,chapter,owners}=wl.io.state();
  return {image,values,outputs,chapter,owners,status:result.status,
    header:document.querySelector('#hud')?.textContent??'',issues:wl.io.diagnose(),
    width,height,samples:orbitSamples};
}

async function replay(browser,page,width,n,actions){
  const height=width*9/16;
  const p=await browser.page(page+'?manual=1&quality=native&size='+width+'x'+height);
  try{
    await p.ready(60000);await p.ev('document.fonts.ready.then(()=>true)');
    const device=await p.ev('({adapter:globalThis.adapter,chrome:navigator.userAgent})');
    assert.equal(device.adapter.isFallbackAdapter,false);
    const frames=[];
    for(const [i,a] of actions.entries()){
      const {image,header,...f}=await p.ev('('+apply+')('+JSON.stringify([...a,'m'+i])+')',30000);
      assert.deepEqual([f.width,f.height,f.samples,image.hdrFormat],[width,height,4,'rg11b10ufloat']);
      assert.ok(image.coverage>0&&image.peak>0);
      if(i===actions.length-1)assert.notEqual(f.status,'applied');
      else assert.equal(f.status,'applied',JSON.stringify(a));
      if(a[0]==='set'&&i<actions.length-1)assert.equal(f.values.finish,a[1].changes.finish);
      const rho=[7850,8960,2700,4550][f.values.finish];
      assert.equal(f.outputs.massKg,Math.fround(rho*Math.fround(.000195)));
      assert.deepEqual(f.issues,[]);
      frames.push({hdr:image.hdr,rgba:image.rgba,coverage:image.coverage,peak:image.peak,
        hud:sha(header),state:digest(f),finish:f.values.finish,mass:f.outputs.massKg,status:f.status});
    }
    assert.equal(new Set(frames.map(f=>f.finish)).size,n);
    assert.ok(new Set(frames.map(f=>f.hdr)).size>=n);
    assert.equal(frames.at(-1).finish,frames.at(-2).finish);
    assert.deepEqual(p.errors(),[]);
    assert.deepEqual(await p.ev('wl.renderer.errors??[]'),[]);
    assert.equal(await p.ev('!!(wl.trap||wl.lost)'),false);
    return {device,frames};
  }finally{await p.close();}
}
function setup(n){
  const {columns,projected}=versions(n),path=join(root,model);
  const inputs=Object.entries({columns,projected}).map(([key,text])=>{
    const c=compile(path,{portable:true,readFile:p=>p===path?text:defaultRead(p)});
    assert.equal(c.diags.errors.length,0);
    const page=webPage(c).replace('<head>',()=>'<head><script>('+instrument+')();('+observe+')();</script>');
    const file=join(cwd,key+n+'.html');writeFileSync(file,page);
    return {key,url:pathToFileURL(file).href,source:sha(text),shader:sha(c.wgsl),
      controls:digest(Object.entries(c.meta.presentation.controls.finish).sort(([a],[b])=>a.localeCompare(b)))};
  });
  assert.equal(inputs[0].shader,inputs[1].shader);
  assert.equal(inputs[0].controls,inputs[1].controls);
  return inputs;
}
try{
  const rows=[3,4].map(n=>({n,inputs:setup(n)})),cases=[];
  for(const width of [1920,3840]){
    const browser=await launch({width,height:width*9/16,developer:false});
    try{
      for(const {n,inputs} of rows){
        const actions=[
          ['set',{changes:{finish:0,rpm:18}}],
          ['save',{key:'original'}],
          ['jump',{key:'service'}],
          ...Array.from({length:n},(_,finish)=>['set',{changes:{finish,rpm:12+5*finish,travel:finish/n}}]),
          ['restore',{key:'original'}],
          ['set',{changes:{finish:n-1,rpm:22}}],
          ['set',{changes:{finish:n,rpm:40}}]
        ];
        const a=await replay(browser,inputs[0].url,width,n,actions);
        const b=await replay(browser,inputs[1].url,width,n,actions);
        assert.deepEqual(a,b);
        cases.push({width,height:width*9/16,n,actions,inputs:inputs.map(({url,...entry})=>entry),...a});
        console.log(width,n,actions.length,'matched HDR, display, text, output, controls and rejected command');
      }
    }finally{await browser.close();}
  }
  const record={base,model,cases};
  if(process.argv.includes('--record'))writeFileSync(output,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  else if(!process.argv.includes('--preview'))assert.deepEqual(record,JSON.parse(readFileSync(output)));
}finally{rmSync(cwd,{recursive:true,force:true});}
