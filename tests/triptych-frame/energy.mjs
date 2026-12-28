// A completed image and an equivalent image can both be physically wrong.
// Validate all independently identified folded samples, plus one per 257
// raster positions, against the original two-interface optical model.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {band} from './band.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {probeAt} from '../continuation/critical.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/triptych-frame'),...widths]=process.argv.slice(2);
assert.ok(['--measure','--audit'].includes(mode));
const counters=()=>({samples:0,within:0,uncertain:0,under:0,over:0,halfOrLess:0,doubleOrMore:0});
function score(stats,row){
  const {minRatio,maxRatio}=row;
  stats.samples++;
  if(maxRatio<.99)stats.under++;
  else if(minRatio>1.01)stats.over++;
  else if(minRatio>=.99&&maxRatio<=1.01)stats.within++;
  else stats.uncertain++;
  if(maxRatio<=.5)stats.halfOrLess++;
  if(minRatio>=2)stats.doubleOrMore++;
  if(!stats.low||stats.low.maxRatio>maxRatio)stats.low=row;
  if(!stats.high||stats.high.minRatio<minRatio)stats.high=row;
}
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const data=JSON.parse(readFileSync(join(dir,'quality-'+w+'.json'))),frames=data.frames;
  assert.equal(data.header.w,w);
  const solved=data.header.solarSearch==='inverse+guided';
  // Reuse the independently captured compute-only result, never as a
  // rendering input. It must have observed the same ordered physical poses.
  const referenceDir=solved?join(ROOT,'evidence/triptych-frame'):dir;
  const proof=JSON.parse(readFileSync(join(referenceDir,'receiver-'+w+'.json')));
  const hdr={aboveOnePercent:0,worstChannel:0};
  const single=counters(),multiple=counters(),poses=[],seen=new Set();
  const inverse={single:counters(),multiple:counters(),worstChannel:0,aboveOnePercent:0};
  const sources={reference:digest(reference.toString()),critical:digest(probeAt.toString()),
    frame:digest(readFileSync(join(dir,'quality-'+w+'.json'))),
    receiver:digest(readFileSync(join(referenceDir,'receiver-'+w+'.json')))};
  if(solved){
    const raw=readFileSync(join(referenceDir,'quality-'+w+'.json'));
    const guided=JSON.parse(raw);
    sources.guided=digest(raw);
    assert.equal(proof.header.fullScene,sources.guided);
    assert.deepEqual(guided.header.steps,data.header.steps);
    const sequence=f=>[f.ticks,f.values,f.phase,f.faces,f.passes];
    assert.deepEqual(guided.frames.map(sequence),frames.map(sequence));
    assert.deepEqual(guided.setup.adapter,data.setup.adapter);
    assert.equal(guided.setup.agent,data.setup.agent);
  }else assert.equal(proof.header.fullScene,sources.frame);
  let positions=0;
  for(const frame of frames){
    if(seen.has(frame.phase)){assert.ok(!frame.energy);continue;}
    seen.add(frame.phase);
    const {info,rgb,hash}=frame.energy,t=info.t,s=info.phase;
    assert.equal(frame.phase,s);
    const sample=band(w,t,s),{mask,ids}=sample;
    assert.deepEqual(sample.info,info);
    positions+=mask.length;
    const buf=gunzipSync(Buffer.from(rgb,'base64'),{maxOutputLength:ids.length*12});
    assert.equal(buf.length,ids.length*12);assert.equal(digest(buf),hash);
    const capture=proof.frames[poses.length];
    assert.deepEqual(capture.info,info);
    const answer=gunzipSync(Buffer.from(capture.rgb,'base64'),{maxOutputLength:ids.length*12});
    assert.equal(answer.length,buf.length);assert.equal(digest(answer),capture.hash);
    const tally=counters();
    for(const [j,id] of ids.entries()){
      const x=id%w,y=Math.floor(id/w),k=mask[id-w*info.first];
      const measured=[0,1,2].map(c=>buf.readFloatLE(12*j+4*c));
      assert.ok(measured.every(v=>Number.isFinite(v)&&v>=0));
      const ref=reference(x,y,w,s);
      const solution=ref.complete?ref:probeAt(x,y,w,s);
      assert.equal(solution.roots.length,k);
      const range=solution.rgbRange.reduce(([a,b],[l,h])=>[a+l,b+h],[0,0]);
      const sum=measured[0]+measured[1]+measured[2];
      assert.ok(range[0]>0&&range[1]>=range[0]);
      if(solved){
        let bound=0;
        for(let c=0;c<3;c++)for(const v of solution.rgbRange[c])
          bound=Math.max(bound,Math.abs(measured[c]/v-1));
        if(bound>.01)hdr.aboveOnePercent++;
        if(bound>hdr.worstChannel){
          hdr.worstChannel=bound;hdr.witness={t,x,y,measured,envelope:solution.rgbRange};
        }
      }
      const row={t,x,y,k,measured,range,minRatio:sum/range[1],maxRatio:sum/range[0]};
      score(k===1?single:multiple,row);score(tally,row);
      const values=[0,1,2].map(c=>answer.readFloatLE(12*j+4*c));
      assert.ok(values.every(v=>Number.isFinite(v)&&v>=0));
      const flux=values[0]+values[1]+values[2];
      const test={t,x,y,k,measured:values,range,minRatio:flux/range[1],maxRatio:flux/range[0]};
      score(k===1?inverse.single:inverse.multiple,test);
      let delta=0;
      for(let c=0;c<3;c++){
        for(const bound of solution.rgbRange[c])delta=Math.max(delta,Math.abs(values[c]/bound-1));
      }
      if(delta>inverse.worstChannel){
        inverse.worstChannel=delta;inverse.witness={t,x,y,values,envelope:solution.rgbRange};
      }
      if(delta>.01)inverse.aboveOnePercent++;
    }
    const {low,high,...totals}=tally;
    poses.push({t,...totals});
    console.error(w,t,tally.samples,tally.under,tally.over);
  }
  assert.equal(seen.size,6);
  assert.ok(single.samples&&multiple.samples);
  const eligible=[single,multiple].every(a=>a.samples===a.within);
  // Known failures in the full guided renderer must remain visible.
  // Acceptance of the independent mathematical receiver is a separate gate.
  assert.equal(proof.tally.mismatches,0,'GPU candidate count differs from the independent mask');
  assert.equal(inverse.aboveOnePercent,0,'Receiver RGB outside the one percent bound');
  const summary={w,positions,poses,single,multiple,eligible,inverse,sources};
  if(solved){
    assert.equal(eligible,true,'Integrated receiver total energy exceeds tolerance');
    assert.equal(hdr.aboveOnePercent,0,'Integrated receiver channel outside one percent');
    summary.hdr=hdr;
  }
  const file=join(dir,'energy-'+w+'.json');
  if(mode==='--measure')writeFileSync(file,JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(summary,JSON.parse(readFileSync(file)));
  console.log(JSON.stringify(summary));
}
