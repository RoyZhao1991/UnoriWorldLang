// Independent checks for the Cobalt two-interface receiver band. The
// solver gets only a common chart and row-major targets. Counts and
// physical references are constructed here only for verification.
import assert from 'node:assert/strict';
import {W,H,pitch,first,last,seconds} from '../branches/fold-lines.mjs';
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {disk} from '../projection/cert/disks.mjs';
import {forward} from '../triptych-reference.mjs';
import {reference} from '../fold-flux-reference.mjs';
import {probe} from '../continuation/critical.mjs';
import {rgb} from '../branches/precision.mjs';

const count=W*(last-first+1),ox=3.6,oy=.6;
const px=i=>(i+.5-W/2)*pitch,py=j=>(H/2-j-.5)*pitch;
function time(t){
  if(!Number.isInteger(t)||t<0||t>360)throw new RangeError('Expected tick 0..360');
  return seconds(t);
}

export function bandTargets(t){
  const s=time(t),angle=.033*Math.sin(.52*s),a=Math.cos(angle),b=Math.sin(angle);
  const domain=cobalt(s).domain.map((v,i)=>v-(i<2?ox:oy));
  const parameters=[[0,0],[-.6*a,-.6*b],s];
  const targets=new Float64Array(2*count);
  for(let y=first,k=0;y<=last;y++)for(let x=0;x<W;x++){
    targets[k++]=px(x)+3*a-ox;
    targets[k++]=py(y)+3*b-oy;
  }
  return {t,s,W,H,first,last,count,domain,parameters,targets};
}

// The single-precision clock reaches just over six seconds at tick 360.
// The jet-based probe also covers this endpoint and nearly singular roots.
function truth(x,y,t,s){
  const r=s<=6?reference(x,y,W,s):null;
  return r?.complete?r:probe(x,y,W,t);
}
function selected(indices){
  if(indices===undefined)return count;
  if(!Array.isArray(indices)&&!ArrayBuffer.isView(indices))throw TypeError('Invalid pixel list');
  if(!indices.length)throw new RangeError('Empty pixel list');
  const used=new Uint8Array(count);
  for(const k of indices){
    if(!Number.isInteger(k)||k<0||k>=count||used[k])throw new RangeError('Invalid or repeated pixel index');
    used[k]=1;
  }
  return indices.length;
}
const overlaps=(a,b)=>a[0]<=b[1]&&b[0]<=a[1]&&a[2]<=b[3]&&b[2]<=a[3];

// read(k) returns an array of {u,v,jacobian} in the *local* chart.
// indices always use absolute band offsets. A stride of 1 checks all
// energies; larger strides never subsample a multiple-root target.
// Returned roots are never corrected using the reference. The actual
// position and determinant drive the flux, even close to a caustic.
export function auditBand(t,read,{indices,stride=257}={}){
  if(typeof read!=='function')throw TypeError('Expected a result reader');
  if(!Number.isSafeInteger(stride)||stride<1)throw new RangeError('Invalid energy stride');
  const s=time(t),queries=selected(indices);
  const model=cobalt(s),[u0,u1,v0,v1]=model.domain;
  const {mask,stats}=atlas(model).raster(W,H,first,last,pitch,true);
  const energy={stride,requested:0,checked:0,aboveOnePercent:0,ambiguous:0,max:0,maxBound:0,worst:null};
  const result={t,queries,expected:0,paths:0,verified:0,verifiedPaths:0,within1:0,
    counts:{},energy,maxResidual:0,worstResidual:null,failures:0,reasons:{},failed:[],
    band:{pixels:count,histogram:stats.histogram,uncertain:stats.uncertain}};
  for(let i=0;i<queries;i++){
    const k=indices?indices[i]:i,x=k%W,y=first+Math.floor(k/W);
    // Zero is the atlas's unresolved sentinel, never proof of an empty pixel.
    let exact=mask[k]?null:truth(x,y,t,s);
    const n=mask[k]||exact.roots.length;
    assert.ok(n>0&&n%2===1);
    result.expected+=n;
    result.counts[n]=(result.counts[n]??0)+1;
    const measure=n>1||k%stride===0;
    if(measure)energy.requested++;
    const points=read(k);
    function reject(reason,details={}){
      result.failures++;
      result.reasons[reason]=(result.reasons[reason]??0)+1;
      if(result.failed.length<8)result.failed.push({k,x,y,reason,expected:n,count:points?.length??0,...details});
    }
    if(!Array.isArray(points)){reject('unresolved');continue;}
    result.paths+=points.length;
    const p=[px(x),py(y)],boxes=[],paths=[];
    let degree=0,issue;
    for(let j=0;j<points.length;j++){
      const r=points[j];
      if(!r||![r.u,r.v,r.jacobian].every(Number.isFinite)){issue??='nonfinite';continue;}
      const u=r.u+ox,v=r.v+oy,jacobian=r.jacobian;
      if(u<u0||u>u1||v<v0||v>v1){issue??='outside';continue;}
      const f=forward(u,v,s);
      const residual=Math.hypot(f.receiver[0]-p[0],f.receiver[1]-p[1]);
      if(residual>result.maxResidual){
        result.maxResidual=residual;
        result.worstResidual={k,x,y,slot:j,u:r.u,v:r.v,jacobian};
      }
      // A wide uniqueness box alone could certify a root near an
      // inaccurate representative. Also bound the real intercept error.
      if(!(residual<=1e-6)){issue??='residual';continue;}
      const box=disk(model,...p,{u,v,jacobian});
      if(!box){issue??='uncertified';continue;}
      if(boxes.some(b=>overlaps(b,box))){issue??='overlap';continue;}
      boxes.push(box);
      degree+=Math.sign(jacobian);
      if(measure)paths.push({...f,jacobian});
    }
    result.verifiedPaths+=boxes.length;
    if(issue){reject(issue);continue;}
    if(boxes.length!==n){reject('count');continue;}
    if(degree!==1){reject('orientation');continue;}
    result.verified++;
    if(!measure)continue;
    exact??=truth(x,y,t,s);
    assert.equal(exact.roots.length,n,'inconsistent independent counts at '+[t,x,y]);
    assert.ok(exact.rgbRange.every(([a,b])=>a>0&&b>=a&&Number.isFinite(b)));
    const actual=rgb(paths,p);
    if(!actual.every(v=>v>0&&Number.isFinite(v))){reject('invalid-energy');continue;}
    energy.checked++;
    const errors=actual.map((v,j)=>Math.abs(v/exact.rgb[j]-1));
    const error=Math.max(...errors),channel=errors.indexOf(error);
    // Check both ends of the independently enclosed reference so
    // uncertainty at the 1% gate cannot silently round into a pass.
    const bound=Math.max(...actual.map((v,j)=>Math.max(...exact.rgbRange[j].map(a=>Math.abs(v/a-1)))));
    if(!energy.worst||error>energy.max){
      energy.max=error;
      energy.worst={k,x,y,channel,error,bound,actual:actual[channel],
        reference:exact.rgb[channel],range:exact.rgbRange[channel],determinants:points.map(p=>p.jacobian)};
    }
    energy.maxBound=Math.max(energy.maxBound,bound);
    if(error>.01){energy.aboveOnePercent++;reject('energy',{error,bound});}
    else if(bound>.01){energy.ambiguous++;reject('energy-bound',{error,bound});}
    else result.within1++;
  }
  result.ok=result.failures===0&&result.verified===queries&&result.within1===energy.requested;
  return result;
}
