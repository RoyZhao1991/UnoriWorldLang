// Reconstruct the entire independent multiplicity field and re-evaluate
// the saved f32 energy samples. No renderer, native solver or timing page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {pitch,W} from '../branches/fold-lines.mjs';
import {build} from './build.mjs';
import {header} from './session.mjs';
import {audit} from './audit.mjs';

const [dir=join(ROOT,'evidence/triptych-peers'),...sizes]=process.argv.slice(2);
for(const w of sizes.length?sizes.map(Number):[1920,3840]){
  const data=JSON.parse(readFileSync(join(dir,'quality-'+w+'.json')));
  const fixture=build(w,data.header.ticks);
  assert.deepEqual(data.header,header(fixture));
  audit(data,fixture);
  const {fullHeight,h,y0,phases,ticks}=data.header;
  const rows=[];
  for(const [i,{output}] of data.results.world.frames.entries()){
    const s=phases[i],model=cobalt(s);
    const {mask,stats}=atlas(model).raster(w,fullHeight,y0,y0+h-1,pitch*W/w,true);
    const countMatches=stats.uncertain===0&&digest(mask)===output.mask;
    assert.ok(countMatches,'Independent multiplicity mask differs');
    let worst=0,multi=0;
    assert.equal(output.samples.length,11);
    for(const [j,[k,r,g,b,n]] of output.samples.entries()){
      assert.equal(k,j*Math.floor(w*h/11));
      const x=k%w,y=y0+Math.floor(k/w);
      const ref=reference(x,y,w,s);
      assert.ok(ref.complete);
      assert.equal(ref.roots.length,n);
      assert.equal(n,mask[k]);
      if(n>1)multi++;
      for(const [c,range] of ref.rgbRange.entries())for(const endpoint of range){
        const v=[r,g,b][c];
        assert.ok(Number.isFinite(v)&&v>0&&endpoint>0);
        worst=Math.max(worst,Math.abs(v/endpoint-1));
      }
    }
    const row={w,t:ticks[i],targets:w*h,countMatches,reference:stats.histogram,
      observed:output.histogram,samples:output.samples.length,multiSamples:multi,maxRelativeChannelBound:worst};
    rows.push(row);
    if(!countMatches||worst>.01)process.exitCode=1;
  }
  console.log(JSON.stringify(rows));
}
