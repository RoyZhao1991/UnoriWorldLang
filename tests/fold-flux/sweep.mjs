// Six untouched pages, one identical 50-tick keyboard sequence. Keep
// whole-frame digests and the independent radiometry at a fixed pixel.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {replayFoldArchive} from '../guided-history.mjs';
import {openPages,digest} from '../scatter-beam.mjs';
import {frame} from '../grazing-replay.mjs';
import {press} from '../resident-rays.mjs';
import {build} from './build.mjs';
import {pixel,probe,radii,rotations} from './reference.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/fold-flux'),...rest]=process.argv.slice(2);
replayFoldArchive(import.meta.url,mode,dir);
assert.ok(['--run','--audit'].includes(mode)&&!rest.length,'sweep.mjs --run DIR | --audit [DIR]');
const file=join(dir,'lens.json'),width=320,height=180;
const versions=['guided','general','ring'],budgets=[9,16];
const sequence=[];
for(const [angle,spans] of [['Q','FTNW'],['H','NW'],['D','NW'],['V','NW']])
  for(const span of spans)for(let stop=0;stop<4;stop++)
    sequence.push(['Key'+angle,'Key'+span,'Digit'+stop]);
const stills=sequence.length;
sequence.push(['KeyD','KeyN','Digit0','Space'],[],[],['Digit2'],['Space'],[],
  ['Digit0'],['Space'],[],[]);

// Compute the reference solely from the control sequence. No measured
// radius, solver output or pixel value enters these predictions.
function predictions(){
  let angle=0,radius=.04,live=0,phase=0,stop=0;
  return sequence.map(keys=>{
    for(const code of keys){
      if(code in rotations)angle=rotations[code];
      else if(code in radii){radius=radii[code];live=0;}
      else if(code==='Space')live=1-live;
      else {assert.match(code,/^Digit[0-3]$/);stop=Number(code.at(-1));}
    }
    if(live){
      phase=Math.fround(phase+Math.fround(1/60));
      radius=.04+.30*(1-Math.cos(phase));
    }
    const {rgb,rays,gap}=probe({angle,radius,width,stop});
    assert.deepEqual(rays.map(r=>r.blocked),[1,2,3].map(n=>n===stop));
    return {angle,radius,live,phase,stop,rgb,gap};
  });
}

// frame() already captured the matching HDR and display buffers in memory.
// Hash every byte of the state range in addition to the runtime check word.
async function inspect(w,h,x,y){
  const {hdr,rgba}=capture;
  if(hdr.byteLength!==w*h*8||rgba.byteLength!==w*h*4)throw Error('unexpected image size');
  const a=new Float16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  let lit=0,peak=0;
  for(let j=0;j<a.length;j+=4){
    const m=Math.max(a[j],a[j+1],a[j+2]);
    if(!Number.isFinite(a[j]+a[j+1]+a[j+2]))throw Error('non-finite radiance');
    if(m>0)lit++;
    peak=Math.max(peak,m);
  }
  const i=4*(y*w+x),[from,to]=wl.prog.meta.stateRange;
  const stateBytes=new Uint8Array(wl.prog.mem.buffer,from,to-from);
  const controls=['angle','radius','live','phase','cut'].map(k=>wl.state('caustic.'+k));
  return {controls,raw:await sha(stateBytes),rgb:[a[i],a[i+1],a[i+2]],lit,peak};
}

const pages={},info={};
for(const n of budgets)for(const version of versions){
  const id=n+'-'+version,b=build('sweep',n,version);
  pages[id]=b.page;info[id]=b.info;
  assert.equal(b.info.source,info[n+'-guided'].source);
}
const header={width,height,pixel:pixel(width),sequence,info,expected:predictions(),
  probe:digest(frame.toString()+inspect.toString()+press.toString())};
const error=(rgb,i)=>rgb.map((v,j)=>v-header.expected[i].rgb[j]);
const norm=a=>Math.max(...a.map(Math.abs));
if(mode==='--run'){
  mkdirSync(dir,{recursive:true});
  assert.ok(!existsSync(file),'Use a fresh directory for new measurements');
  const rows={};
  await openPages(width,pages,async open=>{
    for(const id of Object.keys(pages))await open(id,async p=>{
      const series=rows[id]=[];
      for(const [i,keys] of sequence.entries()){
        // press processes the entire chord in one tick. Empty chords still
        // advance one tick, including during the WL-level pause.
        if(keys.length)await press(p,...keys);
        const f=await p.ev('('+frame+')('+(keys.length?0:1)+','+width+')',90000);
        const sample=await p.ev('('+inspect+')(...'+JSON.stringify([width,height,...header.pixel])+')');
        series.push({...f,...sample,error:error(sample.rgb,i)});
      }
    });
  });
  writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
}
const data=JSON.parse(readFileSync(file,'utf8'));
assert.deepEqual(data.header,header);
assert.deepEqual(Object.keys(data.rows),Object.keys(info));
const base=data.rows['9-guided'];
// A 0.0015 linear tolerance includes half precision and position error at
// the narrowest caustic. Each independent path contributes over 0.08.
const tolerance=.0015;
for(const n of budgets)for(const version of versions){
  const id=n+'-'+version,rows=data.rows[id],guided=data.rows[n+'-guided'];
  assert.equal(rows.length,sequence.length);
  let maxError=0,maxBranchError=0,beyond=0,differentHDR=0,differentDisplay=0;
  for(const [i,f] of rows.entries()){
    const t=header.expected[i],label=id+' frame '+i+' '+sequence[i].join(' ');
    assert.equal(f.ticks,i+1,label);
    assert.equal(f.faces,t.stop?18:16,label);
    assert.ok(f.adapter.fallback===false&&f.bytes>0&&f.wasm>0,label);
    assert.deepEqual(f.adapter,base[0].adapter,label);
    assert.ok(f.lit>0&&f.lit<=width*height&&Number.isFinite(f.peak)&&f.peak>0,label);
    assert.match(f.state,/^[0-9a-f]{1,8}$/);
    for(const k of ['hdr','rgba','raw'])assert.match(f[k],/^[0-9a-f]{64}$/);
    for(const k of ['state','raw','controls'])assert.deepEqual(f[k],base[i][k],label+' '+k);
    const [angle,radius,live,phase,cut]=f.controls;
    assert.equal(angle,Math.fround(t.angle*Math.PI/180),label);
    assert.equal(cut,Math.fround([0,-1,.2,.8][t.stop]),label);
    assert.equal(live,t.live,label);
    assert.equal(phase,t.phase,label);
    if(i<stills)assert.equal(radius,Math.fround(t.radius),label);
    else assert.ok(Number.isFinite(radius)&&Math.abs(radius-t.radius)<2e-7,label);
    if(version==='general')for(const k of ['hdr','rgba','rgb','lit','peak'])
      assert.deepEqual(f[k],guided[i][k],label+' '+k);
    if(f.hdr!==guided[i].hdr)differentHDR++;
    if(f.rgba!==guided[i].rgba)differentDisplay++;
    assert.ok(f.rgb.length===3&&f.rgb.every(Number.isFinite),label);
    assert.deepEqual(f.error,error(f.rgb,i),label);
    const e=norm(f.error);
    maxError=Math.max(maxError,e);
    if(e>tolerance)beyond++;
    if(version!=='ring')assert.ok(e<=tolerance,label+' radiance error '+e);
    if(i<stills&&t.stop){
      const open=i-t.stop,expected=header.expected[open];
      const branch=expected.rgb.map((v,j)=>v-t.rgb[j]);
      assert.ok(Math.min(...branch)>.08,label);
      const residual=norm(branch.map((v,j)=>rows[open].rgb[j]-f.rgb[j]-v));
      maxBranchError=Math.max(maxBranchError,residual);
      if(version!=='ring')assert.ok(residual<=2*tolerance,label+' branch error '+residual);
    }
  }
  for(const k of ['hdr','rgba']){
    const dynamic=rows.slice(stills).map(f=>f[k]);
    assert.equal(dynamic[3],dynamic[4],id+' freeze '+k);
    assert.equal(dynamic[4],dynamic[5],id+' hold '+k);
    assert.notEqual(dynamic[5],dynamic[6],id+' stopped aperture '+k);
    assert.notEqual(dynamic[6],dynamic[7],id+' resume '+k);
    assert.notEqual(dynamic[0],dynamic.at(-1),id+' evolution '+k);
  }
  console.log(JSON.stringify({id,frames:rows.length,maxError,maxBranchError,beyond,differentHDR,differentDisplay}));
}
