import assert from 'node:assert/strict';
import {reference} from '../fold-flux-reference.mjs';
import {digest} from '../scatter-beam.mjs';

const hdr='rgba16float',z='depth32float';
// The first image is a fresh redraw of the initial, unadvanced state.
// Shadows were initialized at startup and only change with the sun.
export function expectedPasses(w,moving,canvas){
  const h=w*9/16;
  const image=(format,samples=1,down=0,mip=0)=>[format,w>>down,h>>down,samples,mip,0];
  const resolved=format=>[image(format,4),image(format),'clear'];
  const draw=name=>[name,'draw',3,1];
  const indexed=name=>[name,'drawIndexed',6,1];
  const screen=(name,target=image(hdr),load='clear')=>({targets:[[target,null,load]],depth:null,draws:[draw(name)]});
  return [
    ...(moving?[0,1,2].map(i=>({targets:[],depth:[[z,2048,2048,1,0,i],'clear'],
      draws:i?[]:[indexed('sh_0')]})):[]),
    {targets:[hdr,'rg16float'].map(resolved),depth:[image(z,4),'clear'],
      draws:[indexed('fs_2'),draw('sky_fs')]},
    {targets:[hdr,hdr,'rgba8unorm'].map(resolved),depth:[image(z,4),'read'],
      draws:[indexed('motion_fs_2')]},
    ...['sources','transport','temporal','lens'].map(n=>screen(n)),
    ...['half_fs','blur_fs'].map(n=>screen(n,image('rg16float',1,1))),
    ...Array.from({length:6},(_,m)=>screen('down_fs',image(hdr,1,1+m,m))),
    screen('up_fs',image(hdr,1,1),'load'),
    screen('grade_fs',image(canvas))
  ];
}

function optics(w,f,i){
  const sum=v=>v.reduce((a,b)=>a+b,0);
  const locations=[[140,29],[289,22]].map(p=>p.map(x=>Math.ceil((x+.5)*w/320)-1));
  assert.deepEqual(f.points.map(p=>[p.x,p.y]),locations);
  let worst=0,multi=0;
  for(const {x,y,rgb,codes} of f.points){
    assert.equal(rgb.length,3);assert.equal(codes.length,3);
    assert.ok(rgb.every(c=>Number.isFinite(c)&&c>=0));
    assert.ok(codes.every(c=>Number.isInteger(c)&&c>=0&&c<=255));
    const ref=reference(x,y,w,f.phase);
    assert.ok(ref.complete&&[1,3].includes(ref.roots.length));
    if(i===0)assert.equal(ref.roots.length,3);
    if(ref.roots.length===3)multi++;
    worst=Math.max(worst,Math.abs(sum(rgb)/sum(ref.rgb)-1));
  }
  return {worst,multi};
}

// A strict comparison target for independently implemented engines.
// Workload checking stays separate because the API, draw names and target
// handles are engine-specific. No scores are inferred from this record.
export function contract({header:{w,h,steps,raySunPaths},frames}){
  return {w,h,steps,raySunPaths,frames:frames.map(f=>{
    const {ticks,values,phase,faces,hdrFormat,canvasFormat,hdr,rgba}=f;
    return {ticks,values,phase,faces,hdrFormat,canvasFormat,hdr,rgba};
  })};
}

// Call after auditing each engine's own workload trace. This comparison
// checks the ordered image/state contract, not equivalence of the work.
export function assertEquivalent(world,peer){
  assert.deepEqual(peer.setup.adapter,world.setup.adapter);
  assert.equal(peer.setup.agent,world.setup.agent);
  assert.deepEqual(contract(peer),contract(world));
}

export function audit(data,header){
  assert.deepEqual(data.header,header);
  const {w,h,steps}=header,{setup,frames}=data;
  assert.equal(setup.adapter.fallback,false);
  assert.ok(setup.agent&&setup.bytes.complete&&setup.bytes.liveBytes>=w*h*80);
  assert.equal(frames.length,steps.length);
  let live=1,speed=1,phase=0,ticks=0,worst=0,multi=0;
  const shown=new Map();
  for(const [i,f] of frames.entries()){
    const e=steps[i],previous=phase;
    if(e.key==='Space')live=1-live;
    if(e.key==='KeyR')speed=-speed;
    ticks+=e.ticks;
    if(live)for(let j=0;j<e.ticks;j++)phase=Math.fround(phase+speed*Math.fround(1/60));
    assert.equal(f.ticks,ticks);
    assert.deepEqual(f.values,[live,speed,phase]);
    assert.equal(f.phase,phase);
    assert.match(f.state,/^[0-9a-f]{1,8}$/);
    assert.equal(f.faces,40);assert.equal(f.cinemaPasses,5);
    assert.equal(f.submits,header.solarSearch==='inverse+guided'?2:1);
    assert.equal(f.hdrFormat,hdr);
    assert.ok(['bgra8unorm','rgba8unorm'].includes(f.canvasFormat));
    assert.equal(f.canvasFormat,frames[0].canvasFormat);
    assert.deepEqual(f.passes,expectedPasses(w,phase!==previous,f.canvasFormat),'unexpected work at sample '+i);
    assert.equal(f.bands.length,3);
    for(const {lit,peak} of f.bands){
      assert.ok(Number.isInteger(lit)&&lit>0&&lit<=w*h/3&&Number.isFinite(peak)&&peak>1);
    }
    for(const k of ['hdr','rgba'])assert.match(f[k],/^[0-9a-f]{64}$/);
    if(shown.has(phase)){
      for(const k of ['hdr','rgba','bands','points'])assert.deepEqual(f[k],shown.get(phase)[k],'revisited pose '+i);
    }else shown.set(phase,f);
    const check=optics(w,f,i);
    worst=Math.max(worst,check.worst);multi+=check.multi;
  }
  assert.equal(shown.size,6);
  assert.ok(worst<=.01,'Cobalt RGB sum deviates from reference by '+worst);
  for(const k of ['hdr','rgba'])assert.equal(new Set(frames.map(f=>f[k])).size,shown.size);
  return {w,h,frames:frames.length,poses:shown.size,passes:frames.map(f=>f.passes.length),
    peak:Math.max(...frames.flatMap(f=>f.bands.map(b=>b.peak))),
    optics:{checked:frames.length*2,multi,maxRelativeRGBSum:worst,withinOnePercent:worst<=.01},
    liveBytes:setup.bytes.liveBytes,contract:digest(JSON.stringify(contract(data))),
    scope:header.solarSearch==='inverse+guided'?'WorldLang inverse and guided frame quality only':'WorldLang guided nine-attempt frame quality only'};
}
