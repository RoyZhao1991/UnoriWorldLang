// A three-decimal HUD can hide differences in shaft angle. Check the values
// sent to the shader and track the individual reasons a frame may disagree.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {names} from '../../orbit-edit/common.mjs';
import {logs,source,evidence} from './records.mjs';
import {frozen} from './frozen.mjs';
import {reference,schedule} from './oracle.mjs';
import {sha} from './replay.mjs';

const read=side=>JSON.parse(gunzipSync(readFileSync(join(evidence,'webgpu','05-'+side+'-first.json.gz'))));
const a=read('world'),b=read('three');
const pairs=Object.fromEntries(names.map(n=>[n,{maxAbs:0,different:0}]));
const tally={frames:0,connected:0,state:0,angle:0,hdr:0,rgba:0,withoutAngle:0,disconnected:0};
for(const [i,v] of a.frames.entries()){
  const w=b.frames[i];
  assert.equal(v.extra[1],w.extra[1]);
  const connected=!!v.extra[1];
  tally.frames++;if(connected)tally.connected++;
  let state=false;
  for(const [j,n] of names.entries()){
    const d=Math.abs(v.state[j]-w.state[j]);
    if(!d)continue;
    state=true;
    const pair=pairs[n];
    pair.different++;
    pair.maxAbs=Math.max(pair.maxAbs,d);
  }
  const hdr=v.hdr!==w.hdr,rgba=v.rgba!==w.rgba,angle=v.state[8]!==w.state[8];
  if(state)tally.state++;
  if(angle)tally.angle++;
  if(hdr)tally.hdr++;
  if(rgba)tally.rgba++;
  if((hdr||rgba)&&!angle)tally.withoutAngle++;
  if((hdr||rgba||state)&&!connected)tally.disconnected++;
}
const data=logs().filter(t=>t.id==='05');
const original=source(data.find(t=>t.side==='world').rows.at(-1))['main.wl'];
const aligned=readFileSync(new URL('../language/parallel/main.wl',import.meta.url),'utf8');
const peer=source(data.find(t=>t.side==='three').rows.at(-1));
const step=(await import('data:text/javascript;base64,'+Buffer.from(peer['drive.mjs']).toString('base64')));
const alpha=[0,.125,.375,.875,1-2**-24];
const keys=schedule('05');
const runs=await frozen(({build,instantiate})=>[original,aligned].map((code,j)=>{
  const p=instantiate(build(code)),ref=reference('05');
  const {addr,words}=p.meta.layout.uniforms;
  assert.equal(words,4);
  const f=Math.fround;
  let maxError=0,views=0,paused=0,parallel=0;
  p.init();
  for(const [i,key] of keys.entries()){
    if(key){p.key(key,1);p.key(key,0);}
    p.tick();
    const r=ref(key),state=names.map(n=>p.state('main.'+n));
    assert.deepEqual(state,(j?b:a).frames[i].state);
    const [,yaw,swing,lamp,live,speed,k,,drive,slope]=state;
    for(const t of alpha){
      p.view(t);
      const [shaft,...others]=p.f32.slice(addr/4,addr/4+words);
      assert.deepEqual(others,[yaw,swing,lamp]);
      const expected=f(drive+(live?f(f(f(speed*t)*f(1+r.b+k))/f(60*slope)):0));
      assert.equal(shaft,expected);
      const independent=r.angle+(live?speed*t*r.ratio/60:0);
      maxError=Math.max(maxError,Math.abs(shaft-independent));
      views++;if(!live)paused++;if(r.b)parallel++;
      p.drain();
    }
  }
  assert.ok(maxError<4e-6);
  return {sha256:sha(code),views,paused,parallel,maxError};
}));
// The archived Three.js page only schedules integer steps. Confirm that
// the actual hand-off writes the solved angle. Do not invent a peer API.
let sent,active=0;
const app={draw:p=>{sent=[...p];}};
step.connect(app,step.drive);
for(const v of b.frames){
  app.draw([...v.state.slice(0,8),v.extra[1]]);
  assert.deepEqual(sent,[v.state[8],...v.state.slice(1,4)]);
  if(v.state[4])active++;
}
const report={tally,pairs,alpha,runs,three:{integerSteps:b.frames.length,active,
  page:sha(peer['index.html']),driver:sha(peer['drive.mjs']),fractionalViews:null}};
const out=join(evidence,'balance.json');
if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
else assert.deepEqual(report,JSON.parse(readFileSync(out)));
console.log({tally,runs,three:report.three});
