// A new spatial relation with no finite cutoff. Inferring zero transfer
// from separated bounding boxes would lose every long-range connection.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {src,mem} from '../../../util.mjs';
import {same,sha} from '../harness.mjs';
import {line} from '../cases.mjs';
import {pair,info} from './pair.mjs';
const fixture=readFileSync(new URL('./long-range/main.wl',import.meta.url),'utf8');
const law=readFileSync(new URL('./long-range/coupling.wl',import.meta.url),'utf8');

export function remote(){
  const duo=pair({text:fixture},src(fixture,{'coupling.wl':law}));
  let maxResidual=0,maxFlow=0,maxGain=0;
  const witness=[];
  const steps=512;
  for(let t=0;t<steps;t++){
    const spread=[8,16,32,64,16,8,4,128][Math.floor(t/7)%8];
    const responseFactor=[.5,1,2][Math.floor(t/19)%3];
    const drive=1+t%7/4;
    const input={spread,responseFactor,drive};
    const q=duo[0].step(input);duo[1].step(input);same(duo);
    assert.equal(q.status,0);
    const x=[[0,0,0],[0,4,0],[0,0,6],[3,2,1],[spread,0,0]];
    const k=[1,2,.5,1,responseFactor],v=[...q.values,q.last];
    const g=(i,j)=>k[i]*k[j]/(1+x[i].reduce((s,d,a)=>s+(d-x[j][a])**2,0));
    const residual=v.map((value,i)=>.25*value+v.reduce((s,w,j)=>s+g(i,j)*(value-w),0)-(i===0?drive:0));
    maxResidual=Math.max(maxResidual,...residual.map(Math.abs));
    maxGain=Math.max(maxGain,Math.abs(q.gain-g(0,4)));
    maxFlow=Math.max(maxFlow,Math.abs(q.remoteFlow-g(0,4)*(v[0]-v[4])));
    assert.ok(q.gain>0&&q.remoteFlow>0);
    if(t===0||t===49)witness.push({input,gain:q.gain,current:q.remoteFlow,referenceGain:g(0,4)});
  }
  // At the largest component of the error, each nonnegative Laplacian
  // term has the same sign as that error, hence ||error|| <= ||r||/.25.
  const maxPotentialBound=maxResidual/.25;
  assert.ok(maxPotentialBound<1e-5&&maxGain<1e-7&&maxFlow<1e-6);
  return {steps,maxResidual,maxPotentialBound,maxGain,maxFlow,witness,builds:duo.map(info),
    source:sha(fixture),law:sha(law),state:sha(duo[1].state)};
}
export function limit(checkers){
  const code=line(32);
  const diags=checkers.map(check=>check(mem,src(code)).json()[0]);
  for(const d of diags){
    assert.equal(d.code,'E0471');
    assert.match(d.message,/spatial candidate graph exceeds 512 links/);
  }
  return {source:sha(code),code:diags[0].code,message:diags[0].message};
}
