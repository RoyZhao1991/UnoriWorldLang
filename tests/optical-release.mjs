// Public single-file releases. Use the same keyboard input and composited
// pixels as a viewer. No manual mode, development hooks or frame selection.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {png} from '../src/image.mjs';
import {launch,stats} from './browser.mjs';
import {buildOpticalProgram} from './optical-programs.mjs';
import {focus} from './focus.mjs';
import {digest} from './scatter-beam.mjs';
import {ROOT} from './util.mjs';

const [mode,folder,...more]=process.argv.slice(2);
assert.ok(['--build','--run','--audit'].includes(mode)&&folder&&!more.length,
  'node tests/optical-release.mjs --build DIR | --run DIR | --audit DIR');
const dir=resolve(folder),record=join(dir,'release.json');
const width=320,height=180;
const jobs={
  triptych:['default','wait','Space','wait','KeyR','Space','wait','Space','KeyR','Space','wait'],
  nacre:['default','wait','Space','wait','KeyW','KeyC','KeyC','KeyW','Space','wait'],
  disk:['default','pause','wait','resume','KeyP','KeyS','KeyF','KeyD','Digit1','Digit0','KeyH','KeyS']
};

function build(name){
  const {page,info}=buildOpticalProgram(name,'current',true);
  // Release metadata strips private names. Use the matching compiler layout
  // to interpret just the scalar fields of the public rewind snapshot.
  const entry=join(ROOT,Object.keys(info.deps)[0]);
  const c=focus(readFileSync(entry,'utf8'),{entry,release:true});
  assert.ok(c.release&&c.proof.ok);
  assert.equal(digest(c.wasm),info.wasm);
  const [base,end]=c.meta.rewind;
  const fields={};
  for(const [id,{addr,words,type}] of Object.entries(c.meta.state)){
    assert.ok(words===1&&['bool','f32'].includes(type)&&addr>=base&&addr+4<=end);
    fields[id.split('.').at(-1)]=[addr-base,type];
  }
  const file=join(dir,name+'.html');
  if(mode!=='--audit'&&!existsSync(file))writeFileSync(file,page,{flag:'wx'});
  assert.equal(digest(readFileSync(file)),info.page,name+' release differs from this build');
  return {name,...info,stateBytes:end-base,fields};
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

// Executed in the release page. The full snapshot stays in the browser.
async function observe({fields,stateBytes}){
  const canvas=document.querySelector('#gpu');
  const {ticks,paused,clock}=await window.wl.world.snapshot();
  const {state,queue}=clock;
  if(!document.querySelector('#trap').hidden||window.wl.prog||window.wl.step||
     canvas.width!==320||canvas.height!==180||queue.length||state.byteLength!==stateBytes)
    throw Error('Unexpected release, viewport, trap, queued input or snapshot layout');
  const view=new DataView(state.buffer,state.byteOffset,state.byteLength);
  const values={};
  for(const [name,[offset,type]] of Object.entries(fields))
    values[name]=type==='bool'?view.getInt32(offset,true):view.getFloat32(offset,true);
  return {ticks,paused,values};
}

async function show(browser,program){
  const {name,fields,stateBytes}=program;
  const url=pathToFileURL(join(dir,name+'.html')).href+'?quality=native&size='+width+'x'+height;
  const p=await browser.page('about:blank');
  try{
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    const nav=await p.cdp('Page.navigate',{url});
    assert.ok(!nav.errorText,nav.errorText);
    await p.ready(45000);
    const frames=[];
    let prior;
    for(const key of jobs[name]){
      // Disk has no WL pause key. The public transport stops the world clock.
      if(key==='pause'||key==='resume')await p.ev('wl.world.'+key+'()');
      else if(key!=='default'&&key!=='wait'){await p.key(key,true);await p.key(key,false);}
      await p.ev('new Promise(ok=>{let n=8;function next(){if(--n)requestAnimationFrame(next);else ok(true)}requestAnimationFrame(next)})');
      const state=await p.ev('('+observe.toString()+')('+JSON.stringify({fields,stateBytes})+')');
      const {width:w,height:h,rgba}=png(await p.shot());
      assert.deepEqual([w,h],[width,height]);
      frames.push({key,...state,hash:digest(rgba),display:stats(rgba),delta:prior?changes(prior,rgba):null});
      prior=rgba;
    }
    const env=await p.ev(`({browser:navigator.userAgent,offline:!navigator.onLine,
      resources:performance.getEntriesByType('resource').filter(r=>!r.name.startsWith('data:')&&!r.name.startsWith('blob:')).length})`);
    assert.deepEqual(p.errors(),[]);
    return {name,...env,frames};
  }finally{await p.close();}
}

function audit({name,browser,offline,resources,frames}){
  assert.ok(browser&&offline===true&&resources===0);
  assert.deepEqual(frames.map(f=>f.key),jobs[name]);
  assert.ok(frames[0].display.std>0&&frames[0].display.colours>1);
  let live=1,speed=1,calm=0,focus=1,paused=false;
  const deg=x=>Math.fround(x*Math.PI/180);
  let angle=0,diameter=deg(.53),stopX=0;
  const seen=new Map();
  for(const [i,{key,values,ticks,hash,display,delta,paused:held}] of frames.entries()){
    const label=name+' '+i+' '+key,prev=frames[i-1];
    assert.ok(Number.isInteger(ticks)&&ticks>=0,label);
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.ok(Number.isFinite(display.mean)&&display.mean>=0&&display.mean<=255&&
      Number.isFinite(display.std)&&display.std>=0&&Number.isInteger(display.colours)&&display.colours>0,label);
    if(key==='pause')paused=true;
    if(key==='resume')paused=false;
    assert.equal(held,paused,label);
    if(prev&&prev.paused&&paused)assert.equal(ticks,prev.ticks,label);
    else if(prev&&!paused)assert.ok(ticks>prev.ticks,label);
    if(name==='disk'){
      if(key==='KeyP')diameter=0;
      if(key==='KeyS')diameter=deg(.53);
      if(key==='KeyF')diameter=deg(2);
      if(key==='KeyD')angle=deg(30);
      if(key==='KeyH')angle=0;
      if(key==='Digit1')stopX=Math.fround(3.648);
      if(key==='Digit0')stopX=0;
      assert.deepEqual(values,{angle,diameter,stopX},label);
    }else{
      if(key==='Space')live=1-live;
      if(key==='KeyR')speed=-speed;
      if(key==='KeyW')calm=1-calm;
      if(key==='KeyC')focus=1-focus;
      const {seconds,...flags}=values;
      assert.deepEqual(flags,name==='triptych'?{live,speed}:{live,calm,focus},label);
      assert.ok(Number.isFinite(seconds),label);
      if(prev&&live)assert.ok((seconds-prev.values.seconds)*speed>0,label+' clock direction');
      if(prev&&!live&&!prev.values.live)assert.equal(seconds,prev.values.seconds,label+' frozen time');
    }
    // Compare repeated frozen images exactly, including the W/C round trip.
    // A direction change at frozen time must not move the glass.
    if(name==='disk'||!live){
      const id=JSON.stringify(name==='disk'?[angle,diameter,stopX]:[values.seconds,calm,focus]);
      if(seen.has(id)){
        assert.equal(hash,seen.get(id).hash,label);
        assert.deepEqual(display,seen.get(id).display,label);
      }else{
        if(name==='disk')assert.ok(![...seen.values()].some(f=>f.hash===hash),label);
        seen.set(id,frames[i]);
      }
    }
    if(!prev){assert.equal(delta,null);continue;}
    const stable=name==='disk'?['pause','wait','resume'].includes(key):!live&&!prev.values.live&&['wait','KeyR'].includes(key);
    // Pressing Space can freeze the last frame already on screen.
    if(key!=='Space'||live)assert.equal(hash===prev.hash,stable,label);
    if(hash===prev.hash)assert.deepEqual(delta,{count:0,max:0},label);
    else assert.ok(Number.isInteger(delta.count)&&delta.count>0&&delta.count<=width*height&&
      Number.isInteger(delta.max)&&delta.max>0&&delta.max<=255,label);
  }
  console.log(JSON.stringify({name,frames:frames.length,distinct:new Set(frames.map(f=>f.hash)).size,
    changed:frames.slice(1).map(f=>f.delta.count)}));
}

if(mode!=='--audit')mkdirSync(dir,{recursive:true});
if(mode==='--run')assert.ok(!existsSync(record),'Use a fresh directory for a new capture');
const header={width,height,probe:digest(show.toString()+observe.toString()+changes.toString()+stats.toString()),
  programs:Object.keys(jobs).map(build)};
if(mode==='--build'){
  for(const {name,page,pageBytes} of header.programs)console.log(JSON.stringify({name,page,pageBytes}));
}else{
  if(mode==='--run'){
    const browser=await launch({width,height,developer:false});
    const captures=[];
    try{
      for(const program of header.programs)captures.push(await show(browser,program));
    }finally{await browser.close();}
    writeFileSync(record,JSON.stringify({header,captures})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(record,'utf8'));
  assert.deepEqual(data.header,header);
  assert.deepEqual(data.captures.map(c=>c.name),Object.keys(jobs));
  for(const c of data.captures){assert.equal(c.browser,data.captures[0].browser);audit(c);}
}
