// Pass the checkout at 4660205 to recapture. With no argument this checks
// current builds, the archived fingerprints, all changed channels and the
// physical error bounds without launching Chrome.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {base,digest,read} from './architecture-build.mjs';
import {archived} from './archive-optics.mjs';
import {ROOT} from './util.mjs';
import {openPages} from './scatter-beam.mjs';
import {checkLinear,displayed} from './ray-linear.mjs';

const width=320,height=180,pixels=width*height;
const keys=[null,'KeyW','Digit2','Space','KeyR'];
const file='acceptance/07/mirror-branches.wl';
const target=join(ROOT,'evidence/architecture/glass.json');
const script=digest(readFileSync(new URL(import.meta.url)));
const names=['split','previous','current'];
const bounds={hdrMax:.002,hdrMean:.0005,max:.012,codes:1,displayMean:.002};

async function builds(dir){
  const load=path=>import(pathToFileURL(resolve(dir,path)));
  const {compile}=await load('src/compile.mjs'),{webPage}=await load('src/web.mjs');
  const {validate}=await load('verify/index.mjs'),{src,mem}=await load('tests/util.mjs');
  const fixture=readFileSync(join(dir,file),'utf8');
  assert.equal(digest(fixture),read('compiled').records[file].debug.source);
  const split=fixture.replace('reflectionBounces:3','reflectionBounces:2').replace('reflectionBranches:2,','');
  function build(source,selector){
    const c=compile(mem,{portable:true,verify:validate,...archived,...src(source)});
    assert.ok(c.proof.ok);
    assert.deepEqual(c.diags.json(),[]);
    assert.match(c.meta.rayShader,selector);
    const page=webPage(c);
    return {page,info:{source:digest(source),wasm:digest(c.wasm),shader:digest(c.meta.rayShader),html:digest(page)}};
  }
  return {split:build(split,/fn rayRebound\(/),
    branch:build(split.replace('cinema {','cinema {reflectionBranches:1,'),/struct RayContinuation/)};
}

// Double-precision optical reference from mirror-branches.browser.test.mjs.
// Unfold the two 45-degree panes. X is the horizontal coordinate at the
// first interface, 8-Z at the second. The two-segment budget clips blue.
function pane(slope,v,L,reach){
  const n=2.42,hyp=Math.hypot(1,slope,v),s=L/(1-slope),x=s*slope;
  const ci=(1-slope)/(hyp*Math.SQRT2),ct=Math.sqrt(1-(1-ci*ci)/(n*n));
  const rs=(ci-n*ct)/(ci+n*ct),rp=(n*ci-ct)/(n*ci+ct);
  const u=(1+slope)/(hyp*Math.SQRT2*n),w=v/(hyp*n);
  const normal=Math.sqrt(1-u*u-w*w);
  return {F:.5*(rs*rs+rp*rp),x:x+(reach-x)*(u-normal)/(u+normal),
    y:s*v+(reach-x)*w*Math.SQRT2/(u+normal)};
}
function ring(u,v,aspect){
  assert.ok(Math.abs(u)<.5&&Math.abs(v)<.5);
  const q=(aspect*u)**2+(5.6*v)**2,d=(q-1)**2;
  return .02+.16*Math.exp(-.9*q)+.72*Math.exp(-20*d)+.08*Math.exp(-4*d);
}
function oracle(i){
  const shift=i>0&&i<4?-.16:0,side=i!==2&&i!==3,white=i===3;
  const rgb=new Float64Array(pixels*3);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(x-159.5)/900,v=(89.5-y)/900;
    const a=pane(u,v,9.996,7),b=pane(-u,v,15.996,6);
    const r=(1-a.F)*(white?1:ring((a.x+4.6)/18,(a.y-.3)/4.2,19.4));
    const g=side?4*a.F*(1-b.F)*ring((8-b.x-12.35-shift)/18.5,(b.y-.45)/5.6,13.9):0;
    rgb.set(white?[r,r,r]:[r,g,0],(y*width+x)*3);
  }
  return rgb;
}

async function capture(){
  if(wl.step(1))throw Error('step failed');
  const rgba=await wl.pixels(0),c=wl.world.cinema,frames=c.stats.frames;
  if(c.save().patch.taa!==0)throw Error('unexpected TAA');
  let copy;
  c.set({taa:.5});
  try{copy=c.snapshot();}finally{c.set({taa:0});}
  const {w,h,image}=(await copy).temporal;
  if(w!==320||h!==180||c.stats.frames!==frames||wl.renderScale!==1||wl.trap||wl.lost||
    wl.renderer.errors.length)throw Error('invalid readback');
  const encode=bytes=>{
    let raw='';
    for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(raw);
  };
  return {faces:c.stats.rayTriangles,state:wl.hash(),hdr:encode(image),rgba:encode(rgba)};
}
function half(word){
  const exponent=word>>10&31,fraction=word&1023;
  assert.notEqual(exponent,31);
  return (word&32768?-1:1)*(exponent?(1+fraction/1024)*2**(exponent-15):fraction*2**-24);
}
function measure(frame,ref){
  const rgb=new Float32Array(3*pixels);
  for(let i=0;i<pixels;i++)for(let c=0;c<3;c++)rgb[3*i+c]=half(frame.hdr.readUInt16LE(i*8+c*2));
  let metrics;
  checkLinear({diagnostic:s=>{metrics=JSON.parse(s);}},
    {rgba:frame.rgba,hdr:rgb,rect:[0,0,width,height]},
    (x,y)=>ref.subarray(3*(width*y+x),3*(width*y+x+1)),{},pixels*3);
  return {hdr:digest(frame.hdr),rgba:digest(frame.rgba),metrics};
}
// Keep the actual old/new channel words, including alpha and signed zero.
// The raw buffers never leave memory. A witness can be decoded offline.
function differences(a,b){
  const changes={hdr:[],rgba:[]};
  for(let k=0;k<pixels*4;k++){
    const x=a.hdr.readUInt16LE(2*k),y=b.hdr.readUInt16LE(2*k);
    if(x!==y)changes.hdr.push([k,x,y]);
    if(a.rgba[k]!==b.rgba[k])changes.rgba.push([k,a.rgba[k],b.rgba[k]]);
  }
  return changes;
}
function summarize(changes,ref){
  const result={};
  for(const key of ['hdr','rgba']){
    const counts=[0,0,0,0],hdr=key==='hdr';
    let max=0,prior=-1;
    for(const [k,a,b] of changes[key]){
      assert.ok(Number.isInteger(k)&&k>prior&&k<4*pixels);
      prior=k;
      assert.notEqual(a,b);
      const p=k>>2,c=k%4;
      counts[c]++;
      assert.equal(c,1,'only the side emitter is on the reflected child');
      const light=ref[p*3+c],ideal=hdr?light:displayed(p%width,Math.floor(p/width),light);
      const values=[a,b].map(n=>{
        assert.ok(Number.isInteger(n)&&n>=0&&n<=(hdr?65535:255));
        const v=hdr?half(n):n;
        assert.ok(Math.abs(v-ideal)<=(hdr?bounds.hdrMax:bounds.codes));
        return v;
      });
      max=Math.max(max,Math.abs(values[0]-values[1]));
    }
    result[key]={n:changes[key].length,counts,max};
  }
  return result;
}
async function record(old,now){
  assert.deepEqual(old.split.info,now.split.info);
  const programs={split:old.split,previous:old.branch,current:now.branch};
  const pages={},info={},raw={};
  for(const k of names){pages[k]=programs[k].page;info[k]=programs[k].info;}
  let device;
  await openPages(width,pages,async open=>{
    for(const name of names)raw[name]=await open(name,async p=>{
      const host=await p.ev('({adapter:wl.world.metrics().adapter,browser:navigator.userAgent})');
      assert.equal(host.adapter.fallback,false);
      device??=host;assert.deepEqual(host,device);
      const list=[];
      for(const key of keys){
        if(key){await p.key(key,true);await p.key(key,false);}
        const f=await p.ev('('+capture+')()',60000);
        f.rgba=Buffer.from(f.rgba,'base64');f.hdr=Buffer.from(f.hdr,'base64');
        assert.equal(f.rgba.length,pixels*4);assert.equal(f.hdr.length,pixels*8);
        list.push(f);
      }
      return list;
    });
  });
  const frames=keys.map((key,i)=>{
    const ref=oracle(i),{faces,state}=raw.split[i];
    const samples={};
    for(const k of names){
      const f=raw[k][i];
      assert.deepEqual([f.faces,f.state],[faces,state]);
      samples[k]=measure(f,ref);
    }
    const changes=differences(raw.split[i],raw.previous[i]);
    const fixed=differences(raw.split[i],raw.current[i]);
    assert.deepEqual(fixed,{hdr:[],rgba:[]});
    return {key,faces,state,reference:digest(ref),samples,changes,
      before:summarize(changes,ref),after:summarize(fixed,ref)};
  });
  return {base,script,width,height,bounds,device,info,frames};
}
function verify(data,now){
  const {info,frames,device}=data;
  assert.deepEqual([data.base,data.script,data.width,data.height,data.bounds],[base,script,width,height,bounds]);
  assert.deepEqual(info.split,now.split.info);
  assert.deepEqual(info.current,now.branch.info);
  assert.equal(info.previous.source,info.current.source);
  for(const field of ['wasm','html','shader']){
    const hashes=names.map(k=>info[k][field]);
    for(const h of hashes)assert.match(h,/^[a-f0-9]{64}$/);
    assert.equal(new Set(hashes).size,3);
  }
  assert.ok(device.adapter.fallback===false&&device.browser);
  assert.deepEqual(frames.map(f=>f.key),keys);
  assert.deepEqual(frames.map(f=>f.faces),[12,12,10,10,12]);
  assert.deepEqual(frames[0].samples,frames.at(-1).samples);
  const total={hdr:{n:0,max:0},rgba:{n:0,max:0}};
  for(const [i,frame] of frames.entries()){
    const ref=oracle(i),{samples,before,after,changes}=frame;
    assert.equal(frame.reference,digest(ref));
    assert.match(frame.state,/^[0-9a-f]+$/);
    assert.deepEqual(samples.current,samples.split);
    assert.deepEqual(before,summarize(changes,ref));
    assert.deepEqual(after,summarize({hdr:[],rgba:[]},ref));
    for(const k of names){
      const m=samples[k].metrics;
      assert.equal(m.n,3*pixels);
      for(const [name,limit] of Object.entries(bounds))assert.ok(m[name]>=0&&m[name]<=limit);
    }
    for(const channel of ['hdr','rgba']){
      for(const k of names)assert.match(samples[k][channel],/^[0-9a-f]{64}$/);
      const mismatch=before[channel].n>0;
      assert.equal(mismatch,samples.previous[channel]!==samples.split[channel]);
      if(i===2||i===3)assert.ok(!mismatch);
      total[channel].n+=before[channel].n;
      total[channel].max=Math.max(total[channel].max,before[channel].max);
    }
  }
  assert.ok(total.hdr.n>0&&total.rgba.n>0);
  const errors=frames.flatMap(f=>Object.values(f.samples).map(s=>s.metrics));
  return {frames:keys.length,before:total,after:{hdr:0,rgba:0},
    errorMax:Object.fromEntries(Object.keys(bounds).map(k=>[k,Math.max(...errors.map(m=>m[k]))]))};
}

const now=await builds(ROOT);
const data=process.argv[2]?await record(await builds(resolve(process.argv[2])),now):read('glass');
const summary=verify(data,now);
if(process.argv[2])writeFileSync(target,JSON.stringify(data)+'\n');
console.log(JSON.stringify(summary));
