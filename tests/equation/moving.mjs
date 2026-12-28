import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';
import {ROOT} from '../util.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {observe} from '../orbit-peer/observe.mjs';
import {input} from './field.mjs';
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {W,H,first,last,pitch,seconds,ticks} from '../branches/fold-lines.mjs';
import {probe} from '../continuation/critical.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {forward} from '../triptych-reference.mjs';
import {rgb} from '../branches/precision.mjs';
import {equationModel,isolateModel} from '../../src/equation-model.mjs';

const [mode='--audit',file=join(ROOT,'evidence/equation/inverse/moving.json'),preview]=process.argv.slice(2);
assert.ok(['--measure','--audit'].includes(mode));
const w=1280,h=720,n=W*(last-first+1);
const entry=join(ROOT,'tests/equation/moving.wl');
const c=compile(entry,{portable:true,verify:validate}),page=webPage(c);
assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
assert.equal(c.meta.compute.live.length,1);
assert.deepEqual(c.meta.compute.jobs.filter(j=>j.inverse).map(j=>j.inverse.table),['$inverse0','$inverse0']);
const sequence=ticks.toSorted((a,b)=>a-b).map(t=>({t}));
sequence.push({key:'Space'},{key:'KeyC'},{pointer:[1,.3,.21]},{pointer:[0,.46,.23]},
  {pointer:[2,.46,.23]},{wheel:3},{key:'ArrowRight',inspect:136,near:[118629]},{key:'ArrowLeft'},{key:'KeyR',inspect:1});
sequence.find(e=>e.t===63).near=[8194];
sequence.find(e=>e.t===111).near=[360295,362856];
const header={w,h,sequence,page:digest(page),wasm:digest(c.wasm),
  program:digest(readFileSync(entry)),optical:digest(readFileSync(join(ROOT,'tests/equation/cobalt.wl'))),
  law:digest(readFileSync(join(ROOT,'tests/equation/law.wl'))),
  render:digest(observe.toString()),probe:digest(sample.toString())};

async function sample(steps,w,h,at){
  const g=wl.world.compute,before=g.stats.dispatches;
  if(wl.step(steps))throw Error('Unexpected asynchronous step');
  await g.prepareFrame();
  if(!wl.frame(0))throw Error('Frame error');
  const image=await readOrbit(wl.renderer.device,w,h);
  const hash=async arr=>new Uint8Array(await crypto.subtle.digest('SHA-256',arr)).toHex();
  const band=await g.read('light'),field=await g.read('field');
  async function stats(a,source,branches,save=false){
    const counts=new Uint8Array(a.length/4),histogram={},issues=[],raw=[];
    let peak=0;
    for(let i=0;i<counts.length;i++){
      const k=a[i*4+3];
      if(k!==1&&k!==3&&issues.length<4)issues.push({i,k,
        p:Array.from(await g.read(source,i,1)),r:Array.from(await g.read(branches,i*7,7))});
      counts[i]=k;histogram[k]=(histogram[k]??0)+1;
      for(let j=0;j<3;j++){
        const v=a[i*4+j];
        if(!(v>0&&Number.isFinite(v)))throw Error('Invalid optical output '+i+','+k);
        peak=Math.max(peak,v);
      }
      if(save&&(k>1||i%257===0))raw.push(...a.subarray(i*4,i*4+4));
    }
    return {digest:await hash(a),mask:await hash(counts),histogram,peak,issues,
      raw:save?new Uint8Array(new Float32Array(raw).buffer).toBase64():undefined};
  }
  if(wl.trap||wl.lost||wl.renderer.errors.length||g.stats.dispatches-before!==5)throw Error('Invalid draw');
  const near=[];
  for(const i of at)near.push({i,point:Array.from(await g.read('pixels',i,1)),
    roots:Array.from(await g.read('branches',i*7,7)),color:Array.from(field.slice(i*4,i*4+4))});
  return {image,near,state:['phase','live','marked','scan'].map(k=>wl.state('moving.'+k)),
    samples:orbitSamples,builds:g.stats.inverseBuilds,band:await stats(band,'points','paths',true),
    field:await stats(field,'pixels','branches')};
}

async function measure(){
  const dir=mkdtempSync(join(tmpdir(),'wl-moving-')),path=join(dir,'moving.html');
  writeFileSync(path,page);
  const browser=await launch({width:w,height:h,developer:false});
  try{
    const p=await browser.page('about:blank'),frames=[];
    try{
      await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
      await p.cdp('Page.navigate',{url:pathToFileURL(path).href+'?manual=1&quality=native&size=1280x720'});
      await p.ready(90000);
      const setup=await p.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent,bytes:wl.world.compute.stats.bytes})');
      let now=0;
      for(const [i,e] of sequence.entries()){
        await input(p,e,w);
        const steps=e.t===undefined?1:e.t-now;
        if(e.t!==undefined)now=e.t;
        const f=await p.ev('('+sample+')('+steps+','+w+','+h+','+JSON.stringify(e.near??[])+')',60000);
        console.log(i,e.t,JSON.stringify([f.state,f.builds,f.band.histogram,f.field.histogram,f.band.issues,f.field.issues]));
        if((e.t??e.inspect)!==undefined)f.band.saved=gzipSync(Buffer.from(f.band.raw,'base64')).toString('base64');
        delete f.band.raw;frames.push(f);
        if(preview&&e.t===111)await p.shot(resolve(preview));
      }
      setup.pool=await p.ev('wl.world.compute.stats.mapPool');
      assert.deepEqual(p.errors(),[]);
      return {header,setup,frames,utc:new Date().toISOString()};
    }finally{await p.close();}
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
}
const data=mode==='--measure'?await measure():JSON.parse(readFileSync(file));
// Persist only after the independent numerical and interaction checks.
const {frames,setup}=data;
assert.deepEqual(data.header,header);
assert.equal(setup.adapter.fallback,false);
assert.ok(setup.pool.workers>=2&&setup.pool.unavailable===0);
assert.equal(setup.pool.builds,frames.at(-1).builds-1);
assert.equal(setup.pool.ranges,setup.pool.builds*setup.pool.workers);
assert.equal(frames.length,sequence.length);
const result={poses:0,pixels:0,multi:0,checked:0,worst:0,near:[]};
for(const [i,f] of frames.entries()){
  const {t,inspect,near}=sequence[i],at=t??inspect;
  assert.equal(f.image.hdrFormat,'rg11b10ufloat');
  assert.equal(f.image.coverage,w*h);
  assert.equal(f.samples,4);
  assert.ok(f.image.peak>1&&f.band.peak>1&&f.field.peak>1);
  assert.deepEqual(f.band.issues,[]);assert.deepEqual(f.field.issues,[]);
  assert.equal((f.field.histogram[1]??0)+(f.field.histogram[3]??0),1280*336);
  assert.equal(f.builds,(frames[i-1]?.builds??0)+Number(frames[i-1]?.state[0]!==f.state[0]));
  if(at===undefined)continue;
  const s=seconds(at);
  assert.equal(f.state[0],s);
  const {mask,stats}=atlas(cobalt(s)).raster(W,H,first,last,pitch,true);
  assert.equal(stats.uncertain,0);assert.equal(f.band.mask,digest(Uint8Array.from(mask)));
  assert.deepEqual(f.band.histogram,stats.histogram);
  const indices=[];
  for(let j=0;j<n;j++)if(mask[j]>1||j%257===0)indices.push(j);
  const raw=gunzipSync(Buffer.from(f.band.saved,'base64'),{maxOutputLength:indices.length*16});
  assert.equal(raw.length,indices.length*16);
  const saved=new Float32Array(raw.buffer,raw.byteOffset,indices.length*4);
  result.poses++;result.pixels+=n;result.multi+=stats.histogram[3];result.checked+=indices.length;
  for(const [j,k] of indices.entries()){
    const x=k%W,y=first+Math.floor(k/W);
    const trial=reference(x,y,W,s),ref=trial.complete?trial:probe(x,y,W,at);
    assert.equal(saved[j*4+3],ref.roots.length);
    for(const [channel,bounds] of ref.rgbRange.entries())for(const endpoint of bounds){
      const error=Math.abs(saved[j*4+channel]/endpoint-1);
      if(error>result.worst){result.worst=error;result.pixel=[at,x,y,channel];}
    }
  }
  assert.deepEqual(f.near.map(a=>a.i),near??[]);
  if(f.near.length){
    const model=equationModel(entry,'project',[s]);
    const solver=isolateModel(model,c.meta.compute.live[0].domain,{nx:330,ny:73,bins:256});
    for(const {i,point,roots,color} of f.near){
      const exact=solver.solve(point);
      assert.equal(exact.status,'isolated');
      assert.equal(roots[0],exact.roots.length);
      assert.equal(roots[1],0);assert.equal(color[3],roots[0]);
      const paths=exact.roots.map(r=>({...forward(r.point[0]+3.6,r.point[1]+.6,s),jacobian:r.det}));
      const error=Math.max(...rgb(paths,point).map((v,j)=>Math.abs(color[j]/v-1)));
      const hits=paths.map((_,j)=>roots.slice(j*4+4,j*4+7));
      for(const r of exact.roots){
        const found=hits.findIndex(([x,y,d])=>Math.abs(d/r.det-1)<=.01&&
          Math.hypot(x-r.point[0],y-r.point[1])<1e-6);
        assert.ok(found>=0,'Unmatched hit at '+i);
        hits.splice(found,1);
      }
      result.near.push({at,i,count:roots[0],error});
      assert.ok(error<=.01);
    }
  }
  console.log(at,result.checked,result.worst);
}
assert.ok(result.worst<=.01);
assert.equal(result.near.length,4);
assert.equal(frames[9].band.digest,frames[10].band.digest);
assert.equal(frames[10].field.digest,frames[11].field.digest);
assert.notEqual(frames[10].image.rgba,frames[11].image.rgba);
assert.notEqual(frames[12].field.digest,frames[13].field.digest);
assert.equal(frames[13].field.digest,frames[14].field.digest);
assert.notEqual(frames[14].field.digest,frames[15].field.digest);
assert.notEqual(frames[15].band.digest,frames[16].band.digest);
assert.deepEqual(frames[15].image,frames[17].image);
assert.deepEqual(frames[18].state.slice(1,3),[1,0]);
console.log(JSON.stringify(result));
if(mode==='--measure')writeFileSync(file,JSON.stringify({...data,result})+'\n',{flag:'wx'});
else assert.deepEqual(data.result,result);
