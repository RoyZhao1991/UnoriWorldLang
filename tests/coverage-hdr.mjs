// Read the actual single-sample resolve destinations and display from the
// same draw. Never benchmark these pages. No shader edits or extra draws
// are needed, including when the renderer reuses its existing depth layer.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile,flatEye} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {openPages,digest} from './scatter-beam.mjs';

function observe(w,h){
  const device=GPUDevice.prototype,tex=GPUTexture.prototype,cmd=GPUCommandEncoder.prototype;
  const create=device.createTexture,view=tex.createView,begin=cmd.beginRenderPass;
  const owners=new WeakMap(),formats=['rg11b10ufloat','rgba16float','rg16float'];
  let hdr,depth,passes=0,resolves=0;
  device.createTexture=function(d){
    if((d.sampleCount??1)===1&&d.size[0]===w&&d.size[1]===h&&formats.includes(d.format))
      return create.call(this,{...d,usage:d.usage|GPUTextureUsage.COPY_SRC});
    return create.call(this,d);
  };
  tex.createView=function(...args){
    const v=view.apply(this,args);owners.set(v,this);return v;
  };
  cmd.beginRenderPass=function(d){
    if(d.depthStencilAttachment&&d.colorAttachments.length===2){
      const [a,b]=d.colorAttachments;
      if(![a,b].every(t=>owners.get(t.view)?.sampleCount===4))throw Error('expected MSAA');
      hdr=owners.get(a.resolveTarget);
      if(b.resolveTarget){depth=owners.get(b.resolveTarget);resolves++;}
      passes++;
    }
    return begin.call(this,d);
  };
  const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
    x=>x.toString(16).padStart(2,'0')).join('');
  let image;
  globalThis.readFrame=async ticks=>{
    image=null;
    for(let j=0;j<ticks;j++){
      if(wl.step(1))throw Error('async tick');
      if(j+1<ticks&&!wl.frame(0))throw Error('missing frame');
    }
    const before=passes,prev=resolves,rgba=await wl.pixels(0);
    const canvas=document.querySelector('canvas'),r=wl.renderer,dev=r.device;
    if(passes!==before+1||!formats.slice(0,2).includes(hdr?.format)||depth?.format!=='rg16float'||
       rgba.length!==w*h*4||canvas.width!==w||canvas.height!==h||wl.renderScale!==1)
      throw Error('unexpected draw, layer format or extent');
    async function copy(t){
      if(t.width!==w||t.height!==h||t.sampleCount!==1)throw Error('invalid resolve target');
      const bytesPerRow=w*(t.format==='rgba16float'?8:4);
      if(bytesPerRow%256)throw Error('unexpected row padding');
      const b=dev.createBuffer({size:h*bytesPerRow,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
      try{
        const e=dev.createCommandEncoder();
        e.copyTextureToBuffer({texture:t},{buffer:b,bytesPerRow},[w,h]);
        dev.queue.submit([e.finish()]);await b.mapAsync(GPUMapMode.READ);
        return new Uint8Array(b.getMappedRange()).slice();
      }finally{b.destroy();}
    }
    image={rgba,hdr:await copy(hdr),depth:await copy(depth)};
    const hashes={};
    for(const k in image)hashes[k]=await hash(image[k]);
    if(wl.trap||wl.lost||r.errors.length)throw Error('invalid device');
    return {hashes,scene:{state:wl.hash(),time:wl.state('main.t'),mirror:wl.state('main.mirror'),
      slide:wl.state('main.slide'),lift:wl.state('main.lift'),stats:wl.stats(),
      resolved:resolves>prev,format:hdr.format,width:w,height:h,adapter:r.info,browser:navigator.userAgent}};
  };
  globalThis.blocks=async(k,step)=>{
    const d=image[k],s=[];
    for(let i=0;i<d.length;i+=step)s.push(hash(d.subarray(i,i+step)));
    return Promise.all(s);
  };
  globalThis.fetchBlocks=(k,step,ids)=>ids.map(i=>{
    const bytes=image[k].subarray(i*step,(i+1)*step);
    let s='';
    for(let j=0;j<bytes.length;j+=8192)s+=String.fromCharCode(...bytes.subarray(j,j+8192));
    return btoa(s);
  });
}

// Interpret a changed channel only after comparing the entire byte stream.
// R11G11B10 uses unsigned mini-floats, while RG16 and RGBA16 are binary16.
function decode(word,n){
  if(n===8)return word;
  const mantissa=n===16?10:n-5,unit=2**mantissa;
  const e=word>>mantissa&31,f=word&(unit-1);
  assert.notEqual(e,31,'non-finite HDR/depth');
  return (n===16&&word>=32768?-1:1)*(e?1+f/unit:f/unit)*2**(Math.max(1,e)-15);
}
async function compare(tabs,k,format){
  const bits=k==='rgba'?[8,8,8,8]:k==='depth'?[16,16]:
    format==='rgba16float'?[16,16,16,16]:[11,11,10];
  const stride=bits.reduce((a,b)=>a+b,0)/8,step=32768;
  const query=(fn,...args)=>Promise.all(tabs.map(p=>p.ev(fn+'(...'+JSON.stringify([k,step,...args])+')',60000)));
  const hashes=await query('blocks');
  const ids=[];
  for(const a of hashes)assert.equal(a.length,Math.ceil(width*height*stride/step));
  hashes[0].forEach((h,i)=>{if(h!==hashes[1][i])ids.push(i);});
  let pixels=0,channels=0,max=-1,at;
  for(let j=0;j<ids.length;j+=12){
    const group=ids.slice(j,j+12),bytes=await query('fetchBlocks',group);
    for(const [p,i] of group.entries()){
      const [a,b]=bytes.map((v,z)=>{
        const data=Buffer.from(v[p],'base64');
        assert.equal(digest(data),hashes[z][i]);
        return data;
      });
      assert.equal(a.length,b.length);
      for(let t=0;t<a.length;t+=stride){
        if(a.readUInt32LE(t)===b.readUInt32LE(t)&&(stride===4||a.readUInt32LE(t+4)===b.readUInt32LE(t+4)))continue;
        pixels++;
        let bit=0;
        for(const [c,n] of bits.entries()){
          const read=d=>n===16?d.readUInt16LE(t+c*2):d.readUInt32LE(t)>>>bit&(2**n-1);
          const x=read(a),y=read(b);bit+=n;
          if(x===y)continue;
          channels++;
          const delta=Math.abs(decode(x,n)-decode(y,n)),index=(i*step+t)/stride;
          if(delta>max){max=delta;at=[index%width,Math.floor(index/width),c,x,y];}
        }
      }
    }
  }
  assert.ok(channels>0);
  return {pixels,channels,max,at};
}

async function interact(p,action){
  if(typeof action==='number')return;
  await p.cdp('Page.bringToFront');
  if(action==='move'){
    await p.mouse('mousePressed',width*500/1280,height*300/720,{button:'left',buttons:1});
    await p.mouse('mouseMoved',width*800/1280,height*490/720,{button:'left',buttons:1});
    await p.mouse('mouseReleased',width*800/1280,height*490/720,{button:'left'});
  }else{
    await p.key('KeyM',true);await p.key('KeyM',false);
  }
}
const [mode,size,file]=process.argv.slice(2),width=Number(size),height=width*9/16;
assert.ok(['--run','--audit'].includes(mode)&&[1280,1920,3840].includes(width)&&file);
const path=join(ROOT,'examples/courtyard/main.wl'),names=['explicit','flat'];
const stages=[0,36,72,108,144,'move','off','on'],planes=['hdr','depth','rgba'];
const pages={},header={width,height,source:digest(readFileSync(path)),stages,
  observer:digest(observe.toString()),probe:digest([decode,compare,interact,record].join('\n'))};
for(const id of names){
  const c=compile(path,{portable:true,verify:validate,[flatEye]:id==='flat'});
  assert.ok(c.proof.ok);
  const original=webPage(c,undefined,{explicitCoverage:id==='explicit'});
  const page=original.replace('<head>','<head><script>('+observe+')('+width+','+height+')</script>');
  assert.ok(page!==original);
  pages[id]=page;
  header[id]={wasm:digest(c.wasm),original:digest(original),observed:digest(page)};
}
assert.notEqual(header.flat.wasm,header.explicit.wasm);
async function record(){
  const frames=[],utc=new Date().toISOString();
  await openPages(width,pages,open=>open('explicit',a=>open('flat',async b=>{
    const tabs=[a,b];
    for(const [i,stage] of stages.entries()){
      const n=i===0?0:i<5?36:1;
      const row={stage,changes:{}};
      for(const [j,p] of tabs.entries()){
        await interact(p,stage);
        row[names[j]]=await p.ev('readFrame('+n+')',120000);
      }
      for(const k of planes)if(row.explicit.hashes[k]!==row.flat.hashes[k])
        row.changes[k]=await compare(tabs,k,row.explicit.scene.format);
      frames.push(row);
    }
  })));
  return {header,frames,utc};
}
if(mode==='--run')writeFileSync(file,JSON.stringify(await record())+'\n',{flag:'wx'});
const data=JSON.parse(readFileSync(file));
assert.deepEqual(data.header,header);
assert.deepEqual(data.frames.map(f=>f.stage),stages);
const base=data.frames[0].explicit.scene;
assert.ok(!base.adapter.fallback&&base.adapter.vendor&&base.browser);
assert.ok(['rg11b10ufloat','rgba16float'].includes(base.format));
const failures=[];
for(const [i,{stage,explicit,flat,changes}] of data.frames.entries()){
  const scene=explicit.scene;
  assert.deepEqual(flat.scene,scene);
  assert.equal(scene.width,width);assert.equal(scene.height,height);
  for(const key of ['adapter','browser','format'])assert.deepEqual(scene[key],base[key]);
  assert.ok(Math.abs(scene.time-(i<5?stage:i+140)/60)<1e-5);
  assert.equal(!!scene.slide,i>=5);assert.equal(!!scene.lift,i>=5);
  assert.equal(!!scene.mirror,stage!=='off');
  assert.equal(scene.stats.views[4].triangles>0,stage!=='off');
  assert.ok(scene.stats.views[0].triangles>0);
  for(const k of planes){
    for(const {hashes} of [explicit,flat])assert.match(hashes[k],/^[a-f0-9]{64}$/);
    assert.equal(!!changes[k],explicit.hashes[k]!==flat.hashes[k]);
    if(changes[k])failures.push({stage,k,...changes[k]});
  }
}
for(const id of names)for(const k of ['rgba','hdr'])
  assert.equal(new Set(data.frames.map(f=>f[id].hashes[k])).size,stages.length);
assert.notEqual(data.frames[4].explicit.hashes.depth,data.frames[5].explicit.hashes.depth);
console.log(JSON.stringify({width,height,format:base.format,frames:stages.length,failures}));
if(failures.length)process.exitCode=1;
