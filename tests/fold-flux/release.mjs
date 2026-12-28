// Publish with the ordinary release compiler. Recheck the original bytes
// before navigation. Snapshots and transport are public release interfaces.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {png} from '../../src/image.mjs';
import {validate} from '../../verify/index.mjs';
import {ROOT,overlay} from '../util.mjs';
import {replayFoldArchive} from '../guided-history.mjs';
import {launch,stats} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {displayed} from '../ray-linear.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {probe,radii,rotations} from './reference.mjs';

const [mode='--audit',folder=join(ROOT,'evidence/fold-flux'),...rest]=process.argv.slice(2);
replayFoldArchive(import.meta.url,mode,folder);
assert.ok(['--run','--audit','--build'].includes(mode)&&!rest.length,'release.mjs --build DIR | --run DIR | --audit [DIR]');
const dir=resolve(folder),file=join(dir,'release.json'),width=320,height=180;
const sources={
  triptych:['functions/triptych/main.wl','functions/shared/wave.wl'],
  sweep:['refraction/caustic.wl']
};
const points={triptych:[[140,29],[289,22]],sweep:[[160,89]]};
const steps={
  triptych:[[],[],['Space'],[],['KeyR'],['Space'],[],['Space'],['KeyR','Space'],[]],
  sweep:[[],['KeyQ','KeyF','Digit0'],['Digit1'],['Digit2'],['Digit3'],['Digit0'],
    ['KeyT'],['KeyN'],['KeyW'],['KeyD','KeyN','Digit2'],['Space'],[],['Space'],[],['Digit0'],['Space'],[]]
};
const path=name=>join(dir,name+'.html');
function publish(name){
  const files=sources[name].map(f=>join(ROOT,'acceptance/07',f));
  const entry=files[0],original=readFileSync(entry,'utf8');
  // The original Triptych has no explicit search budget. Change only
  // that literal for this nine-attempt edition, leaving the file intact.
  const source=/raySunPaths:/.test(original)?original:
    original.replace('rayMediumDepth:1','rayMediumDepth:1,raySunPaths:9');
  const c=compile(entry,{portable:true,release:true,verify:validate,readFile:overlay({[entry]:source})});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&c.release&&!c.meta.universe.adaptive);
  assert.equal(c.meta.cinema.raySunPaths,9);
  assert.equal(c.report.rayPlan.features.solarSearch,'guided');
  const page=webPage(c),html=path(name);
  if(mode==='--build')writeFileSync(html,page);
  if(mode!=='--audit'||existsSync(html))
    assert.equal(digest(readFileSync(html)),digest(page),name+' HTML differs from this compiler build');
  const [base,end]=c.meta.rewind,fields={};
  for(const [id,{addr,type,words}] of Object.entries(c.meta.state)){
    assert.ok(words===1&&['bool','f32'].includes(type)&&addr>=base&&addr+4<=end);
    fields[id.split('.').at(-1)]=[addr-base,type];
  }
  return {name,source:digest(source),deps:Object.fromEntries(files.map((f,i)=>[sources[name][i],digest(readFileSync(f))])),
    page:digest(page),bytes:Buffer.byteLength(page),wasm:digest(c.wasm),fields,stateBytes:end-base};
}

// At a held frame, ask cinema for its existing linear image. The history
// copy is submitted before the first await. No draw sees an altered TAA.
async function snapshot({fields,stateBytes},points){
  const canvas=document.querySelector('#gpu'),world=window.wl.world,c=world.cinema;
  if(window.wl.prog||window.wl.step||window.wl.pixels||!document.querySelector('#trap').hidden||
     canvas.width!==320||canvas.height!==180||c.save().patch.taa!==0)throw Error('invalid release state');
  const count=c.stats.frames,faces=c.stats.rayTriangles;
  const cpu=world.snapshot();
  let gpu;
  c.set({taa:.5});
  try{gpu=c.snapshot();}finally{c.set({taa:0});}
  if(count!==c.stats.frames)throw Error('unexpected draw during readback');
  const {ticks,paused,clock}=await cpu;
  if(clock.state.byteLength!==stateBytes||clock.queue.length)throw Error('invalid snapshot or pending input');
  const view=new DataView(clock.state.buffer,clock.state.byteOffset,stateBytes),values={};
  for(const [key,[at,type]] of Object.entries(fields))
    values[key]=type==='bool'?view.getInt32(at,true):view.getFloat32(at,true);
  const {w,h,image}= (await gpu).temporal;
  if(w!==320||h!==180||image.length!==w*h*8)throw Error('unexpected history dimensions');
  const a=new Float16Array(image.buffer,image.byteOffset,image.length/2);
  const rgb=points.map(([x,y])=>Array.from(a.subarray((y*w+x)*4,(y*w+x)*4+3)));
  let peak=0;
  for(let i=0;i<a.length;i+=4){
    if(!Number.isFinite(a[i]+a[i+1]+a[i+2]))throw Error('non-finite radiance');
    peak=Math.max(peak,a[i],a[i+1],a[i+2]);
  }
  const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    n=>n.toString(16).padStart(2,'0')).join('');
  return {ticks,paused,values,faces,rgb,peak,state:await sha(clock.state),hdr:await sha(image)};
}
async function visit(browser,program,initial=false){
  const {name,fields,stateBytes}=program;
  const url=pathToFileURL(path(name)).href+'?quality=native&size=320x180'+(initial?'&manual=1':'');
  const p=await browser.page('about:blank');
  try{
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    const nav=await p.cdp('Page.navigate',{url});
    assert.ok(!nav.errorText,nav.errorText);
    await p.ready(45000);
    const wait=n=>p.ev('new Promise(ok=>{let n='+n+';function next(){if(--n)requestAnimationFrame(next);else ok(true)}requestAnimationFrame(next)})');
    // The separate startup sample retains the unadvanced first frame.
    // On a normal page hold simulation while dispatching a chord, then
    // run the live clock and hold again for synchronized HDR and display.
    if(!initial)await p.ev('wl.world.pause()');
    const frames=[];
    for(const keys of initial?[[]]:steps[name]){
      if(!initial){
        await Promise.all(keys.flatMap(code=>[p.key(code,true),p.key(code,false)]));
        if(keys.length)await wait(4);
        await p.ev('wl.world.resume()');
        await wait(8);
        await p.ev('wl.world.pause()');
        await wait(4);
      }
      const shot=await p.ev('('+snapshot+')(...'+JSON.stringify([{fields,stateBytes},points[name]])+')',60000);
      const image=png(await p.shot());
      assert.deepEqual([image.width,image.height],[width,height]);
      const codes=points[name].map(([x,y])=>Array.from(image.rgba.subarray((y*width+x)*4,(y*width+x)*4+3)));
      frames.push({keys,...shot,codes,rgba:digest(image.rgba),display:stats(image.rgba)});
    }
    const env=await p.ev(`({browser:navigator.userAgent,offline:!navigator.onLine,
      adapter:wl.world.metrics().adapter,resources:performance.getEntriesByType('resource')
        .filter(r=>!r.name.startsWith('data:')&&!r.name.startsWith('blob:')).length})`);
    assert.deepEqual(p.errors(),[]);
    return {name,initial,...env,frames};
  }finally{await p.close();}
}

const sum=x=>x[0]+x[1]+x[2];
function audit({name,initial,frames,offline,resources,adapter}){
  assert.ok(offline&&resources===0&&adapter.fallback===false);
  assert.deepEqual(frames.map(f=>f.keys),initial?[[]]:steps[name]);
  let angle=0,radius=.04,stop=0,live=name==='triptych'?1:0,speed=1;
  let maxError=0,maxCodeError=0;
  const repeated=new Map();
  for(const [i,f] of frames.entries()){
    const prev=frames[i-1],s=f.values,label=name+' '+i+' '+f.keys.join(' ');
    assert.equal(f.paused,!initial,label);
    assert.ok(Number.isInteger(f.ticks)&&(initial?f.ticks===0:f.ticks>(prev?.ticks??0)),label);
    for(const key of ['state','hdr','rgba'])assert.match(f[key],/^[a-f0-9]{64}$/);
    assert.ok(Number.isFinite(f.peak)&&f.peak>0&&f.display.std>0&&f.display.colours>1,label);
    for(const key of ['rgb','codes']){
      assert.equal(f[key].length,points[name].length);
      assert.ok(f[key].every(c=>c.length===3&&c.every(v=>key==='rgb'?Number.isFinite(v)&&v>=0:
        Number.isInteger(v)&&v>=0&&v<=255)),label);
    }
    for(const code of f.keys){
      if(code==='Space')live=1-live;
      if(code==='KeyR')speed=-speed;
      if(code in rotations)angle=rotations[code];
      if(code in radii){radius=radii[code];live=0;}
      if(code.startsWith('Digit'))stop=Number(code.at(-1));
    }
    assert.equal(f.faces,name==='triptych'?40:stop?18:16,label);
    assert.equal(s.live,live,label);
    let id;
    if(name==='triptych'){
      assert.equal(s.speed,speed,label);
      assert.ok(Number.isFinite(s.seconds),label);
      if(initial){
        assert.equal(s.seconds,0);
        for(const [j,[x,y]] of points.triptych.entries()){
          const ref=reference(x,y,width,0);
          assert.ok(ref.complete&&ref.roots.length===3);
          const error=Math.abs(sum(f.rgb[j])/sum(ref.rgb)-1);
          maxError=Math.max(maxError,error);
          assert.ok(error<=.01,label+' relative RGB sum error '+error);
        }
      }
      if(prev&&live)assert.ok((s.seconds-prev.values.seconds)*speed>0,label);
      if(prev&&!live)assert.equal(s.seconds,prev.values.seconds,label);
      id=s.seconds;
    }else{
      assert.equal(s.angle,Math.fround(angle*Math.PI/180),label);
      assert.equal(s.cut,Math.fround([0,-1,.2,.8][stop]),label);
      if(live){
        assert.ok(s.phase>prev.values.phase,label);
        radius=.04+.30*(1-Math.cos(s.phase));
      }else assert.equal(s.phase,prev?.values.phase??0,label);
      assert.ok(Math.abs(s.radius-radius)<2e-7,label);
      const {x,y,rgb}=probe({width,angle,radius,stop});
      for(let j=0;j<3;j++){
        const error=Math.abs(f.rgb[0][j]-rgb[j]),code=Math.abs(f.codes[0][j]-displayed(x,y,rgb[j]));
        maxError=Math.max(maxError,error);
        maxCodeError=Math.max(maxCodeError,code);
        assert.ok(error<=.0015&&code<=2,label+' HDR/display error '+error+'/'+code);
      }
      id=[s.angle,s.radius,s.cut].join(',');
    }
    if(repeated.has(id)){
      const earlier=repeated.get(id);
      for(const k of ['hdr','rgba','rgb','codes'])assert.deepEqual(f[k],earlier[k],label+' '+k);
    }else if(prev){
      assert.notEqual(f.hdr,prev.hdr,label);
      assert.notEqual(f.rgba,prev.rgba,label);
    }
    repeated.set(id,f);
  }
  const errors=name==='sweep'?{maxHDRError:maxError,maxCodeError}:initial?{maxRelativeRGBSum:maxError}:{};
  console.log(JSON.stringify({name,initial,frames:frames.length,poses:repeated.size,...errors}));
}

if(mode==='--build')mkdirSync(dir,{recursive:true});
const header={width,height,steps,points,programs:Object.keys(sources).map(publish),
  probe:digest(snapshot.toString()+visit.toString())};
if(mode==='--build'){
  for(const {name,page,bytes} of header.programs)console.log(JSON.stringify({name,page,bytes}));
}else{
  if(mode==='--run'){
    assert.ok(!existsSync(file),'Use a fresh directory for new measurements');
    const browser=await launch({width,height,developer:false}),captures=[];
    try{
      captures.push(await visit(browser,header.programs[0],true));
      for(const program of header.programs)captures.push(await visit(browser,program));
    }finally{
      await browser.close();
      writeFileSync(file,JSON.stringify({header,captures})+'\n',{flag:'wx'});
    }
  }
  const data=JSON.parse(readFileSync(file,'utf8'));
  assert.deepEqual(data.header,header);
  assert.deepEqual(data.captures.map(c=>[c.name,c.initial]),[['triptych',true],['triptych',false],['sweep',false]]);
  for(const c of data.captures){
    assert.ok(c.browser&&c.browser===data.captures[0].browser);
    assert.deepEqual(c.adapter,data.captures[0].adapter);
    audit(c);
  }
}
