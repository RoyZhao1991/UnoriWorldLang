// Report only confirmed scopes. A matched transport trace never grants a
// performance score, and a small set of matching points cannot supersede
// a failure in the independently selected multiple-root sample.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {contract} from './check.mjs';

export function summarize(dir=join(ROOT,'evidence/triptych-frame')){
  return [1920,3840].map(w=>{
    const read=prefix=>readFileSync(join(dir,prefix+'-'+w+'.json'));
    const raw=read('quality'),proof=read('receiver'),data=JSON.parse(raw);
    const gpu=JSON.parse(proof),energy=JSON.parse(read('energy'));
    const {single,multiple,inverse,positions}=energy;
    assert.equal(gpu.header.fullScene,digest(raw));
    assert.equal(energy.sources.frame,digest(raw));
    assert.equal(energy.sources.receiver,digest(proof));
    assert.equal(w,data.header.w);assert.equal(w,energy.w);assert.equal(w,gpu.header.w);
    assert.equal(w,gpu.tally.w);assert.equal(positions,gpu.tally.points);
    const unique=data.frames.filter(f=>f.energy);
    assert.equal(unique.length,6);
    assert.deepEqual(gpu.frames.map(f=>f.info),unique.map(f=>f.energy.info));
    const sum=f=>gpu.frames.reduce((v,{info})=>v+f(info),0);
    assert.equal(sum(i=>i.count),gpu.tally.checked);
    assert.equal(sum(i=>(i.last-i.first+1)*w),positions);
    assert.equal(sum(i=>i.histogram[3]),multiple.samples);
    assert.equal(single.samples+multiple.samples,gpu.tally.checked);
    for(const [a,b] of [[single,inverse.single],[multiple,inverse.multiple]]){
      assert.equal(a.samples,b.samples);
      for(const g of [a,b])assert.equal(g.samples,g.within+g.uncertain+g.under+g.over);
    }
    const failed=single.under+single.over+multiple.under+multiple.over;
    const uncertain=single.uncertain+multiple.uncertain;
    assert.equal(energy.eligible,failed+uncertain===0);
    return {size:[w,data.header.h],frames:data.frames.length,poses:unique.length,
      contract:digest(JSON.stringify(contract(data))),fullFrame:{
        mode:'guided',attempts:data.header.raySunPaths,liveBytes:data.setup.bytes.liveBytes,
        samples:gpu.tally.checked,failed,uncertain,multiSamples:multiple.samples,
        multiUnder:multiple.under,multiOver:multiple.over,halfOrLess:multiple.halfOrLess,
        worstLoss:multiple.low,highest:multiple.high,energyPass:energy.eligible},
      receiverOnly:{...gpu.tally,channelBound:inverse.worstChannel,
        aboveOnePercent:inverse.aboveOnePercent,scope:'GPU linear RGB before lens and tone mapping'},
      externalFrameRate:null};
  });
}
