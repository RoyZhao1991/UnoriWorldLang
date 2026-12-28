// Public release pages only. Observe keyboard input and the browser's final
// composited images. No development hooks, forced simulation, or frame retries.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {originalDisk} from './focus.mjs';
import {solarLowering} from '../src/ray-focus.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {png} from '../src/image.mjs';
import {launch,stats} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';

const [mode,file,...more]=process.argv.slice(2);
const current=more[0]==='--current'||more[0]==='--pole';
const index=more[0]==='--pole'?1:0;
if(current)more.shift();
assert.ok(!more.length&&(['--run','--build'].includes(mode)?file:mode==='--audit'),
  'solar-disk-release.mjs --run NEW.json | --audit [capture.json] | --build NEW.html [--current | --pole]');
const record=mode==='--build'||!file?join(ROOT,current?'evidence/solar-chart/release.json':'evidence/solar-disk/release.json'):file;
const hash=x=>createHash('sha256').update(x).digest('hex');
const width=320,height=180;
const jobs=current?[
  {stem:'mirror-edge',paths:1,
    keys:['default','Digit9','KeyT','KeyG','KeyI','KeyP','KeyS','KeyB','KeyB','KeyR','KeyR'],
    states:[0,1,2,3,4,5,4,6,4,4,4]},
  {stem:'mirror-pole',paths:1,keys:['default','KeyG','KeyP','KeyS','KeyB','KeyB','KeyG'],
    states:[0,1,2,1,3,1,0]}
]:[
  {stem:'mirror-disk',paths:9,keys:['default','KeyP','KeyS','KeyF','KeyD','Digit1','Digit0','KeyH','KeyS'],
    states:[0,1,0,2,3,4,3,2,0]},
  // An in-memory derivative of the original one-seed program. The only
  // change is the solar diameter. The existing S key controls the Sun.
  {stem:'mirror-focus',paths:1,keys:['default','KeyS','KeyS'],states:[0,1,0]}
];
function build({stem,paths}){
  const entry=join(ROOT,'acceptance/07',stem+'.wl');
  const original=readFileSync(entry,'utf8');
  const source=stem==='mirror-focus'?original.replace('sun{dir:', 'sun{source_angle:0.53deg,dir:'):original;
  assert.equal(source!==original,stem==='mirror-focus');
  const c=compile(entry,{[solarLowering]:current?undefined:originalDisk,readFile:overlay({[entry]:source}),portable:true,release:true,verify:validate});
  assert.ok(c.proof.ok&&c.release&&!c.meta.universe.adaptive);
  assert.equal(c.meta.cinema.raySunPaths??1,paths);
  const samples=c.report.rayPlan.features.solarDiskSamples;
  assert.ok(Number.isInteger(samples)&&samples>1);
  const page=webPage(c);
  return {page,info:{original:hash(original),source:hash(source),wasm:hash(c.wasm),page:hash(page),
    bytes:Buffer.byteLength(page),samples}};
}
function changes(a,b){
  let count=0,max=0;
  for(let i=0;i<a.length;i+=4){
    const d=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]));
    if(d)count++;
    max=Math.max(max,d);
  }
  return {count,max};
}
async function show(browser,path,keys){
  const url=pathToFileURL(path).href+'?quality=native&size='+width+'x'+height;
  const p=await browser.page(url);
  try{
    assert.ok(await p.until('!!document.querySelector("#gpu")&&!document.getElementById("boot")',45000));
    const frames=[];
    let prior;
    for(const key of keys){
      if(key!=='default'){await p.key(key,true);await p.key(key,false);}
      await p.ev('new Promise(ok=>{let n=6;function next(){if(--n)requestAnimationFrame(next);else ok(true)}requestAnimationFrame(next)})',30000);
      assert.deepEqual(await p.ev('(()=>{const c=document.getElementById("gpu");return [c.width,c.height,document.getElementById("trap").hidden]})()'),
        [width,height,true]);
      const image=png(await p.shot());
      assert.deepEqual([image.width,image.height],[width,height]);
      const pixels=image.rgba;
      frames.push({key,hash:hash(pixels),display:stats(pixels),delta:prior?changes(prior,pixels):null});
      prior=pixels;
    }
    assert.deepEqual(p.errors(),[]);
    return {browser:await p.ev('navigator.userAgent'),frames};
  }finally{await p.close();}
}
const builds=jobs.map(build);
const header={width,height,probe:hash(show.toString()+changes.toString()+stats.toString()),
  programs:jobs.map((job,i)=>({...job,...builds[i].info}))};
async function run(){
  const dir=mkdtempSync(join(tmpdir(),'wl-solar-release-'));
  let browser;
  try{
    browser=await launch({width,height,developer:false});
    const captures=[];
    for(const [i,{stem,keys}] of jobs.entries()){
      const path=join(dir,stem+'.html');
      writeFileSync(path,builds[i].page);
      captures.push(await show(browser,path,keys));
    }
    return {header,captures};
  }finally{await browser?.close();rmSync(dir,{recursive:true,force:true});}
}
if(mode==='--run')writeFileSync(record,JSON.stringify(await run())+'\n',{flag:'wx'});
const data=JSON.parse(readFileSync(record));
assert.deepEqual(data.header,header);
assert.equal(data.captures.length,jobs.length);
for(const [i,{browser,frames}] of data.captures.entries()){
  const {stem,states,keys}=jobs[i];
  assert.ok(browser&&browser===data.captures[0].browser);
  assert.deepEqual(frames.map(f=>f.key),keys);
  assert.ok(frames[0].display.std>0&&frames[0].display.colours>1);
  const seen=new Map();
  for(const [j,{key,hash,display,delta}] of frames.entries()){
    assert.match(hash,/^[a-f0-9]{64}$/);
    if(!seen.has(hash))seen.set(hash,seen.size);
    assert.equal(seen.get(hash),states[j],stem+' transition '+j+' '+key);
    assert.deepEqual(display,frames[states.indexOf(states[j])].display);
    if(!j)assert.equal(delta,null);
    // Camera, light and all surfaces undergo the same half turn. Only
    // these two controls should leave the displayed image unchanged.
    else if(states[j]===states[j-1])assert.deepEqual(delta,{count:0,max:0});
    else assert.ok(Number.isInteger(delta.count)&&delta.count>0&&delta.count<=width*height&&
      Number.isInteger(delta.max)&&delta.max>0&&delta.max<=255);
  }
  console.log(JSON.stringify({stem,page:header.programs[i].page,frames:frames.length,distinct:seen.size,
    changed:frames.slice(1).map(f=>f.delta.count)}));
}
if(mode==='--build')writeFileSync(file,builds[index].page,{flag:'wx'});
