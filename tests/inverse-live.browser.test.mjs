// One .wl map, four consumers, two literal parameters and every supported
// dynamic parameter width. Check raw GPU output without CPU root proposals.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {build} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';

const call='inverse(warp,goals,[-1.5,1.5,-1,1],[13,11],gain,offset,1.25,drive,trim,[0.03125,-0.0625])';
const program=`
universe {adaptive:false}
input gain:f32=1.0
input drive:vec3=vec3(0.0,0.0,1.0)
input nextOffset:vec2=vec2(0.0)
input nextTrim:vec4=vec4(0.0)
input unused:f32=0.0
state offset:vec2=vec2(0.0)
output trim:vec4=vec4(0.0)
on tick(_dt){offset=nextOffset;trim=nextTrim}
@equation fn warp(p:vec2,k:f32,d:vec2,h:f32,a:vec3,b:vec4,c:vec2)->vec2{
  return vec2(p.x*p.x*k*a.z,p.y*h)+d+a.xy+b.xy-b.zw+c
}
storage goals:[vec2;3]
storage startup:[vec4;12]
storage steps:[vec4;12]
storage frames:[vec4;12]
storage demand:[vec4;12]
compute setup(i) start -> goals {
  if i==0{return vec2(0.375,-0.25)}
  if i==1{return vec2(0.5625,0.25)}
  return vec2(-0.25,0.125)
}
compute initial start -> startup = ${call}
compute advance tick -> steps = ${call}
compute render frame -> frames = ${call}
compute sample manual -> demand = ${call}
`;

async function exercise(release){
  const world=wl.world,g=world.compute;
  const read=async name=>[...await g.read(name)];
  const rows=[];
  async function phase(key,input={},first='tick'){
    wl.io.write(input);
    // Vary the first consumer. A manual or frame dispatch must observe
    // changed inputs even if no host simulation step has occurred yet.
    if(first==='manual')g.run('sample');
    if(first==='frame')g.frame(.125);
    if(release)g.tick(.25);
    else await wl.step(1);
    if(first!=='frame')g.frame(.125);
    if(first!=='manual')g.run('sample');
    rows.push({key,builds:g.stats.inverseBuilds,steps:await read('steps'),
      frames:await read('frames'),demand:await read('demand'),trim:wl.io.read('trim').trim});
  }
  const initial=await read('startup'),builds=g.stats.inverseBuilds;
  await phase('initial');
  await phase('unchanged',{gain:1,drive:[0,0,1],unused:42});
  await phase('scalar',{gain:2},'manual');
  await phase('vector',{drive:[.0625,.125,.75]},'frame');
  // Only the development host exposes wl.step to drive .wl on tick.
  // The release host still exercises all four compute dispatch rates.
  if(!release){
    await phase('state',{nextOffset:[-.0625,.0625]});
    await phase('output',{nextTrim:[.0625,-.0625,.03125,.125]});
  }
  const snapshot=await world.snapshot();
  await phase('reversed',{gain:-1.5});
  await phase('repeat',{gain:-1.5,drive:[.0625,.125,.75],unused:-1});
  world.restore(snapshot);
  const restored=await read('steps');
  await phase('restored',{},'manual');
  await phase('afterRestore');
  return {initial,builds,rows,restored,startup:await read('startup'),
    fallback:world.metrics().adapter.fallback,trap:!document.getElementById('trap').hidden};
}

const goals=[[.375,-.25],[.5625,.25],[-.25,.125]];
function check(words,k,x,y){
  assert.equal(words.length,48);
  for(const [i,[a,b]] of goals.entries()){
    const off=16*i,v=(b-y)/1.25,s=(a-x)/k;
    assert.equal(words[off+1],0,'capacity overflow');
    assert.equal(words[off],s>0?2:0);
    if(s<=0)continue;
    const pair=[words.slice(off+4,off+8),words.slice(off+8,off+12)].sort((a,b)=>a[0]-b[0]);
    for(const [j,[u,z,det,valid]] of pair.entries()){
      const root=(2*j-1)*Math.sqrt(s);
      assert.equal(valid,1);
      assert.ok(Math.abs(u-root)<1e-6&&Math.abs(z-v)<1e-6,'wrong branch position');
      assert.ok(Math.abs(det/(2*k*root*1.25)-1)<1e-5,'wrong signed determinant');
    }
  }
}

function validate(run,release){
  assert.equal(run.fallback,false);
  assert.equal(run.trap,false);
  assert.equal(run.builds,1);
  assert.deepEqual(run.initial,run.startup);
  const zero=[0,0,0,0],adjust=[.0625,-.0625,.03125,.125];
  const shape=release?[1.5,.09375,.0625]:[1.5,.0625,-.0625];
  const reference={
    initial:[1,.03125,-.0625],unchanged:[1,.03125,-.0625],scalar:[2,.03125,-.0625],
    vector:[1.5,.09375,.0625],state:[1.5,.03125,.125],output:shape,
    reversed:[-1.125,...shape.slice(1)],repeat:[-1.125,...shape.slice(1)],restored:shape,afterRestore:shape
  };
  check(run.initial,...reference.initial);
  let builds=run.builds;
  for(const row of run.rows){
    const {key,steps,frames,demand,trim}=row;
    if(!['initial','unchanged','repeat','afterRestore'].includes(key))builds++;
    assert.equal(row.builds,builds,'map builds at '+key);
    assert.deepEqual(steps,frames,'tick and frame at '+key);
    assert.deepEqual(steps,demand,'tick and manual at '+key);
    assert.deepEqual(trim,!release&&['output','reversed','repeat','restored','afterRestore'].includes(key)?adjust:zero);
    check(steps,...reference[key]);
  }
  assert.deepEqual(run.rows[0].steps,run.initial);
  const saved=run.rows.find(r=>r.key===(release?'vector':'output'));
  assert.deepEqual(run.restored,saved.steps);
  assert.deepEqual(run.rows.at(-1).steps,saved.steps);
}

test('live inverse tables share dispatch rates, track only parameter changes and resume after rewind',async()=>{
  const pages=[];
  for(const release of [false,true]){
    const c=build(program,{portable:true,release});
    assert.deepEqual(c.diags.json(),[]);
    const jobs=c.meta.compute.jobs.filter(j=>j.inverse);
    assert.deepEqual(jobs.map(j=>j.rate),['start','tick','frame','manual']);
    assert.equal(new Set(jobs.map(j=>j.reads[0])).size,1);
    pages.push({release,html:webPage(c)});
  }
  const browser=await launch({width:320,height:180,developer:false});
  const dir=mkdtempSync(join(tmpdir(),'wl-inverse-live-'));
  try{
    for(const {release,html} of pages){
      const file=join(dir,'live-'+release+'.html');
      writeFileSync(file,html);
      const page=await browser.page(pathToFileURL(file).href+'?manual=1&size=320x180');
      try{
        await page.ready(45000);
        const result=await page.ev('('+exercise+')('+release+')');
        assert.deepEqual(page.errors(),[]);
        validate(result,release);
      }finally{await page.close();}
    }
  }finally{await browser.close();rmSync(dir,{recursive:true,force:true});}
});
