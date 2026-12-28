// Stronger test for a controlled optical substitution. Every changed pixel
// must be in the independently classified region. Outside it, fail closed.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {probeAt} from '../continuation/critical.mjs';
import {band} from '../triptych-frame/band.mjs';
import {pixel} from './stats.mjs';
import {decode} from './compare.mjs';

const [mode='--audit',dir=join(ROOT,'evidence/exit-control-diff'),...widths]=process.argv.slice(2);
assert.ok(['--record','--audit'].includes(mode));
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const h=w*9/16,path=k=>join(dir,k+'-'+w+'.json');
  const read=k=>JSON.parse(readFileSync(path(k),'utf8'));
  const data=read('diff'),summary=read('summary');
  const diff=digest(JSON.stringify(data));
  assert.equal(summary.diff,diff);
  const changes=[];
  for(const row of data.rows){
    const frame=summary.rows.find(s=>s.i===row.i);
    assert.ok(frame);
    const raw=decode(row,w*h);
    if(!raw.length)continue;
    const {tick,phase}=frame;
    const {mask,info}=band(w,tick,phase);
    for(let j=0;j<raw.length;j+=28){
      const k=raw.readUInt32LE(j),x=k%w,y=Math.floor(k/w),roots=mask[k-w*info.first];
      assert.ok(roots>0,'outside reference mask '+[w,tick,x,y]);
      const first=reference(x,y,w,phase);
      const result=first.complete?first:probeAt(x,y,w,phase);
      assert.equal(result.roots.length,roots);
      const obs=pixel(w,h,row,x,y);
      const error=v=>Math.max(...result.rgbRange.flatMap((pair,i)=>pair.map(f=>{
        assert.ok(Number.isFinite(f)&&f>0&&v[i]>=0);
        return Math.abs(v[i]/f-1);
      })));
      const before=error(obs.before),after=error(obs.after);
      const halfGap=Math.max(...[0,2,4].map(d=>Math.abs(raw.readUInt16LE(j+4+d)-raw.readUInt16LE(j+12+d))));
      const byteGap=Math.max(...obs.codesBefore.map((v,i)=>Math.abs(v-obs.codesAfter[i])));
      assert.equal(raw.readUInt16LE(j+10),raw.readUInt16LE(j+18),'HDR alpha changed');
      assert.equal(raw[j+23],raw[j+27],'display alpha changed');
      changes.push({tick,x,y,roots,before,after,halfGap,byteGap,range:result.rgbRange});
    }
  }
  assert.equal(changes.length,summary.result.union);
  const max=k=>changes.reduce((v,a)=>Math.max(v,a[k]),0);
  const stats={w,h,diff,checked:changes.length,worstBefore:max('before'),worstAfter:max('after'),
    maxHalfGap:max('halfGap'),maxDisplayGap:max('byteGap')};
  if(mode==='--record')writeFileSync(path('checked'),JSON.stringify({...stats,changes})+'\n',{flag:'wx'});
  assert.deepEqual(read('checked'),{...stats,changes});
  console.log(stats);
  assert.ok(stats.worstAfter<=.01&&stats.worstBefore<=.01,'receiver radiance outside 1%');
}
