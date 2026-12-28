// Compare both optical methods to the same independent spatial-flux oracle.
// Readbacks are outside all timings. Save only bounds, worst points and hashes.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {focus} from './focus.mjs';
import {reference,plate} from './focus-wave-reference.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {frame} from './grazing-replay.mjs';
import {press} from './resident-rays.mjs';

const [mode='check',file=join(ROOT,'evidence/sunpath/wave.json')]=process.argv.slice(2);
assert.ok(['check','run','json'].includes(mode));
const modular=process.argv[4]==='--module';
const entry=join(ROOT,modular?'acceptance/07/functions/nacre/main.wl':'examples/focusing/main.wl'),source=readFileSync(entry,'utf8'),code=plate(source);
const width=320,height=180;
const pages={},record={source:digest(source),plate:digest(code),width,height,builds:{},frames:[]};
for(const key of ['probes','analytic']){
  const c=focus(code,{legacyStore:!modular,entry,lowering:key==='probes'?
    (modular?{scalar:true,groups:true}:{}):undefined});
  if(modular)assert.equal(c.report.rayPlan.features.solarHelperCalls,key==='probes'?undefined:1);
  assert.ok(c.proof.ok);
  assert.equal(!!c.report.rayPlan.features.solarDifferentials,key==='analytic');
  pages[key]=webPage(c);
  record.builds[key]=digest(pages[key]);
}
function sample(){
  const a=capture.hdr;
  let words='';
  for(let i=0;i<a.length;i+=8192)words+=String.fromCharCode(...a.subarray(i,i+8192));
  return {seconds:wl.state('main.seconds'),calm:!!wl.state('main.calm'),image:btoa(words)};
}
function errors(pixels,t){
  const rgb=new Float64Array(3),max=[0,0,0],worst=[];
  let above=0,at=null;
  assert.equal(pixels.length,width*height*8);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const target=reference(x,y,t);
    for(let i=0;i<3;i++){
      const w=pixels.readUInt16LE(8*(y*width+x)+2*i),e=w>>10;
      assert.ok(e<31,'non-finite or negative radiance');
      const value=e?(1+(w&1023)/1024)*2**(e-15):w*2**-24;
      const err=Math.abs(value-target[i]);
      if(err>max[i]){max[i]=err;worst[i]=[x,y,target[i],value];}
      if(err>.001)above++;
      if(x===57&&y===72&&i===1)at=[target[i],value];
      rgb[i]+=err;
    }
  }
  return {max,worst,above,at,mean:[...rgb].map(v=>v/(width*height))};
}
const steps=[0,7,13,17,10,1,7,13,17,10];
if(mode==='run'){
  await openPages(width,pages,open=>open('probes',a=>open('analytic',async b=>{
    for(const [i,n] of steps.entries()){
      const row={};
      for(const [key,p] of [['probes',a],['analytic',b]]){
        if(i===5)await press(p,'KeyW');
        const snap=await p.ev('('+frame+')('+(i===5?0:n)+','+width+')');
        const {image,...time}=await p.ev('('+sample+')()');
        const pixels=Buffer.from(image,'base64');
        assert.equal(digest(pixels),snap.hdr);
        row[key]={...time,...snap,...errors(pixels,time)};
      }
      record.frames.push(row);
    }
  })));
}else{
  const saved=JSON.parse(readFileSync(file));
  record.frames=saved.frames;
  assert.deepEqual(record,saved);
}
assert.equal(record.frames.length,steps.length);
const result={};
for(const k of Object.keys(pages)){
  const rows=record.frames.map(r=>r[k]);
  result[k]={count:rows.length*width*height*3,max:Math.max(...rows.flatMap(r=>r.max)),
    mean:rows.flatMap(r=>r.mean).reduce((a,b)=>a+b)/(rows.length*3),
    above:rows.reduce((a,r)=>a+r.above,0),tick37:rows[3].at};
}
console.log(mode==='json'?JSON.stringify(result):result);
let ticks=0;
for(const [i,{probes:a,analytic:b}] of record.frames.entries()){
  ticks+=steps[i];
  assert.equal(b.ticks,ticks);
  assert.ok(Math.abs(b.seconds-ticks/60)<1e-5);
  assert.equal(b.calm,i>=5);
  assert.ok(!b.adapter.fallback);
  assert.equal(b.faces,16);
  for(const key of ['ticks','seconds','calm','state','adapter','faces','bytes','wasm'])
    assert.deepEqual(a[key],b[key]);
  for(const r of [a,b]){
    for(const k of ['hdr','rgba'])assert.match(r[k],/^[0-9a-f]{64}$/);
    for(const [k,[x,y,want,val]] of r.worst.entries()){
      assert.equal(reference(x,y,r)[k],want);
      assert.equal(Math.abs(want-val),r.max[k]);
    }
  }
  for(let c=0;c<3;c++){
    assert.ok(b.max[c]<.002&&b.mean[c]<.0001);
    assert.ok(b.max[c]<a.max[c]&&b.mean[c]<a.mean[c]);
  }
}
assert.ok(result.probes.max>.02&&result.analytic.mean<.2*result.probes.mean);
if(mode==='run')writeFileSync(file,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
