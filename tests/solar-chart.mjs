// Capture in memory. Retain complete frame hashes, state, and HDR + sRGB
// for the two physical probes, never a recording or an image sequence.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {focus,originalDisk} from './focus.mjs';
import {expectedStop} from './solar-stop-reference.mjs';
import {displayed} from './ray-linear.mjs';
import {frame} from './grazing-replay.mjs';
import {press} from './resident-rays.mjs';
import {openPages,digest} from './scatter-beam.mjs';
import {webPage} from '../src/web.mjs';

const [mode='--audit',file=join(ROOT,'evidence/solar-chart/stops.json')]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(mode));
const variants=['previous','current','general','storage'],pages={},steps=[];
function probe(x){
  const i=4*(90*320+x),h=capture.hdr;
  const radiance=new Float16Array(h.buffer,h.byteOffset,h.byteLength/2);
  return {rgb:Array.from(radiance.subarray(i,i+3)),display:Array.from(capture.rgba.subarray(i,i+3))};
}
const header={probe:digest([probe,press,frame].join('\n')),reference:digest(readFileSync(join(ROOT,'tests/solar-stop-reference.mjs'))),builds:{}};
for(const [name,x] of [['edge',160],['pole',196]]){
  const edge=name==='edge',entry=join(ROOT,'acceptance/07/mirror-'+name+'.wl');
  const source=readFileSync(entry,'utf8');
  for(const id of variants){
    const general=id==='general',before=id==='previous';
    const c=focus(source,{entry,general,lowering:before?originalDisk:general?{analytic:true}:undefined});
    const f=c.report.rayPlan.features;
    assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
    assert.equal(f.pairedProbes,!general);
    assert.equal(f.solarDiskSamples,16);
    assert.equal(f.solarDiskMaxSamples,before?undefined:32);
    assert.equal(c.meta.cinema.raySunPaths,undefined);
    const page=pages[name+id]=webPage(c,undefined,{fixedSolarFrame:!general,uniformRayNodes:id!=='storage'});
    header.builds[name+id]={source:digest(source),wasm:digest(c.wasm),page:digest(page)};
  }
  let a=false,b=false,t=false,step=0;
  for(const follow of edge?[false,true]:[false])for(const reverse of [false,true])for(const glass of [false,true]){
    const keys=[];
    if(follow!==t)keys.push('KeyT');
    if(reverse!==a)keys.push('KeyR');
    if(glass!==b)keys.push('KeyG');
    a=reverse;b=glass;t=follow;
    for(let i=0;i<(edge?11:6);i++)
      steps.push({name,x,glass,reverse,follow,i,step:++step,keys:[...keys.splice(0),i===10?'KeyI':'Digit'+i]});
  }
  for(const key of ['KeyP','KeyS','KeyB','KeyB'])
    steps.push({name,x,glass:b,reverse:a,follow:t,step:++step,keys:[key]});
}
if(mode==='--run'){
  const rows=steps.map(input=>({input}));
  await openPages(320,pages,async open=>{
    for(const name of ['edge','pole'])for(const id of variants)
      await open(name+id,async p=>{
        for(const row of rows)if(row.input.name===name){
          await press(p,...row.input.keys);
          const shot=await p.ev('('+frame+')(0,320)',60000);
          row[id]={...shot,...await p.ev('('+probe+')('+row.input.x+')')};
        }
      });
  });
  writeFileSync(file,JSON.stringify({header,rows})+'\n',{flag:'wx'});
}
const data=JSON.parse(readFileSync(file));
assert.deepEqual(data.header,header);
assert.deepEqual(data.rows.map(r=>r.input),steps);
const stats={},values=new Map();
let identical=0,physical=0,changed=0;
for(const [j,row] of data.rows.entries()){
  const {name,x,glass,reverse,follow,i,step,keys}=row.input;
  const {previous,current,general}=row;
  assert.deepEqual(current,row.storage,'storage '+JSON.stringify(row.input));
  assert.deepEqual(current,general,'general '+JSON.stringify(row.input));
  for(const k of ['ticks','state','adapter','faces','bytes','wasm'])assert.deepEqual(current[k],previous[k]);
  assert.equal(current.ticks,step);
  assert.ok(!current.adapter.fallback&&current.bytes>0&&current.wasm>0);
  const off=keys[0]==='KeyB'&&data.rows[j-1]?.input.keys[0]!=='KeyB';
  assert.equal(current.faces,(glass?18:6)-(off?2:0));
  for(const shot of [current,previous]){
    for(const k of ['hdr','rgba'])assert.match(shot[k],/^[0-9a-f]{64}$/);
    assert.match(shot.state,/^(?:0|[1-9a-f][0-9a-f]{0,7})$/);
  }
  if(i===undefined){
    if(keys[0]==='KeyP')assert.deepEqual(current,previous);
    else if(!off)for(const id of variants)for(const k of ['hdr','rgba'])
      assert.equal(row[id][k],data.rows[j-2][id][k]);
    continue;
  }
  const ref=expectedStop(name,x,glass,reverse,i,follow);
  physical++;
  const z=Math.abs(ref.sun[2]);
  if(z<=.875||z>=.925){assert.deepEqual(current,previous);identical++;}
  if(current.hdr!==previous.hdr)changed++;
  const label=name+(follow?'-moving':'');
  assert.ok(ref.margin>1e-6);
  if(follow&&i>=9)assert.ok(Math.abs(ref.newVisible-(i===9?5.3125:6.6875))<1e-10);
  values.set([label,glass,reverse,i].join(),row);
  for(const [id,target] of [['previous','legacy'],['current','current']]){
    const r=stats[label+'/'+id]??={n:0,sum:0,worst:0,quadrature:0,codes:0};
    for(let k=0;k<3;k++){
      const v=row[id].rgb[k],want=ref[target][k];
      const err=Math.abs(v-ref.dense[k]);
      r.n++;r.sum+=err;r.worst=Math.max(r.worst,err);
      r.quadrature=Math.max(r.quadrature,Math.abs(v-want));
      r.codes=Math.max(r.codes,Math.abs(row[id].display[k]-displayed(x,90,want)));
      assert.ok(Math.abs(v-want)<.0003,JSON.stringify({id,input:row.input,v,want}));
    }
  }
}
assert.equal(physical,112);
for(const r of Object.values(stats)){
  r.mean=r.sum/r.n;delete r.sum;
  assert.ok(r.codes<=1);
}
const signs=[false,true].map(reverse=>values.get(['edge-moving',true,reverse,10].join()).current);
assert.notEqual(signs[0].state,signs[1].state);
assert.deepEqual(signs[0].rgba,signs[1].rgba);
for(const reverse of [false,true]){
  const get=i=>values.get(['edge',false,reverse,i].join());
  assert.ok(get(2).previous.rgb[0]-get(1).previous.rgb[0]>.025);
  assert.deepEqual(get(1).current.rgb,get(2).current.rgb);
  assert.deepEqual(get(1).current.display,get(2).current.display);
}
console.log(JSON.stringify({physical,identical,changed,states:data.rows.length,stats}));
