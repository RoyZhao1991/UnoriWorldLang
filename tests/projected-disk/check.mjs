// Offline witness independent of the shader and of the Newton seeds.
// The archived trial exports the existing double-precision reference's
// geometry helpers only in the isolated copy.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {displayed} from '../ray-linear.mjs';
import {diskQuadrature} from '../../src/solar-disk.mjs';
const nodes=diskQuadrature().map(([a,b,u])=>[a*Math.sqrt(u),b*Math.sqrt(u)]);
const pi=Math.PI,N=nodes.length,width=3*pi/(2*N);
const dot=([a,b,c],[d,e,f])=>a*d+b*e+c*f;
const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
const scale=(a,s)=>a.map(x=>x*s);
const plus=(a,b,s=1)=>a.map((x,k)=>x+b[k]*s);
const unit=a=>scale(a,1/Math.sqrt(dot(a,a)));

// Orthogonal straight fold on the equal-area disk. The projection of a
// uniform point on that disk has density 2 sqrt(1-x²) / pi. Integrate
// that density divided by sqrt(D+x) only where D+x>0. Split at D=1.
// Eight scalar evaluations after an endpoint substitution, not extra rays.
const abscissae=[[.9801449282487681,.05061426814518486],[.8983332387068135,.11119051722668723],
                 [.7627662049581645,.1568533229389437],[.5917173212478248,.181341891689181]];
const gl=abscissae.flatMap(([p,w])=>[p,1-p].map(v=>[Math.sin(pi*v/2)**2,2*w*Math.cos(pi*v/2)**2]));
function model(D){
  let sum=0;
  if(D<=-1)return 0;
  if(D<1){
    for(const [x,w] of gl)sum+=w*Math.sqrt(1-D+(1+D)*x);
    return (1+D)*sum;
  }
  for(const [x,w] of gl)sum+=4*w*x/Math.sqrt(D-1+2*x);
  return sum;
}
function cubic(t){return t>=1?1:Math.sqrt(t)*t*(17.5+t*(15*t-31.5));}
function fade(t){return t>=1?0:(1-t)**2*(1+2*t);}
function totals(D,a,b){
  let sum=0,active=0;
  for(const [e,n] of nodes){
    const q=D+e*a+n*b;
    if(q<=0)continue;
    const m=cubic(q/width)/Math.sqrt(q);
    sum+=m;
    active+=m*fade(q/(2*width));
  }
  const correction=Math.max(-1,Math.min(Math.sqrt(N),(N*model(D)-sum)/Math.max(1/N,active)));
  return {correction,predicted:(sum+active*correction)/N};
}

// A second integration with midpoint weights and endpoint substitution.
// Only for the dimensionless model. No world position or glass in the sweep.
function exact(D,n=2048){
  const a=Math.sqrt(Math.max(0,D-1)),b=Math.sqrt(D+1);
  let s=0;
  for(let j=0;j<n;j++){
    const t=(j+.5)*pi/n,x=a+(b-a)*Math.sin(t/2)**2;
    s+=Math.sin(t)*Math.sqrt(Math.max(0,1-(x*x-D)**2));
  }
  return 2*(b-a)*s/n;
}
class Stats{
  n=0;over=0;sum=0;max=0;
  add(err,where){
    const d=Math.abs(err);
    assert.ok(Number.isFinite(d));
    this.sum+=d;this.n++;
    if(d>.002)this.over++;
    if(d>this.max){this.max=d;this.worst=where;}
  }
  toJSON(){return {n:this.n,over:this.over,mean:this.sum/this.n,max:this.max,worst:this.worst};}
}
function sweep(){
  const uniform={old:new Stats(),candidate:new Stats()};
  const alt={old:new Stats(),candidate:new Stats()};
  let scalarWorst=0;
  for(const [part,A,B] of [[uniform,-1,1],[alt,1,1+2*width]]){
    for(let j=0;j<768;j++){
      const D=A+(B-A)*(j+.5)/768,oracle=exact(D);
      scalarWorst=Math.max(scalarWorst,Math.abs(oracle-model(D)));
      for(let i=0;i<720;i++){
        const a=Math.cos(i*pi/360),b=Math.sin(i*pi/360);
        let old=0;
        for(const [x,y] of nodes){
          const q=D+x*a+y*b;
          if(q>0)old+=cubic(q/(2*width))/Math.sqrt(q);
        }
        const {predicted}=totals(D,a,b);
        part.old.add(old/N-oracle,[i/2,D]);
        part.candidate.add(predicted-oracle,[i/2,D]);
      }
    }
  }
  assert.ok(scalarWorst<.0005);
  for(const p of [uniform,alt])assert.ok(p.candidate.max<p.old.max&&p.candidate.sum<p.old.sum);
  // Every point is on the dark side at the worst outside-facing direction.
  // No local weighting scheme can recover a positive integral there.
  const D=-.82421875,angle=33.5*pi/180;
  const projection=([x,y])=>D+x*Math.cos(angle)+y*Math.sin(angle);
  assert.ok(nodes.every(p=>projection(p)<=0)&&exact(D)>.24);
  return {crossing:uniform,lit:alt,scalarWorst};
}
// Analytical full roots from the independent geometry, with gradient
// columns of the returned Sun direction checked by symmetric perturbations.
function probe(ray,px,d){
  const q=ray(px,px-3-4*d[0]/d[2],-d[1]);
  return [-q.X,d[1],-q.Z];
}
function filters(ray,px,d,h,rho,p){
  const out=probe(ray,px,d);
  const u=unit(cross(Math.abs(d[2])>.9?[0,1,0]:[0,0,1],d)),v=cross(d,u);
  const along=(axis,s)=>probe(ray,px,unit(plus(d,axis,s)));
  const grad=axis=>scale(plus(along(axis,1e-5),along(axis,-1e-5),-1),.5e5);
  const g=[grad(u),grad(v)],area=dot(cross(...g),out);
  const flip=dot(g[0],g[0])<dot(g[1],g[1]);
  const [a,b]=flip?g.reverse():g;
  const s2=area*area/dot(a,a),weak=unit(cross(out,a));
  const tangent=plus(flip?u:v,flip?v:u,-dot(b,a)/dot(a,a));
  const r=1/256,hi=along(tangent,r),lo=along(tangent,-r);
  if(dot(lo,hi)<.9)return [1,1];
  const bend=dot(weak,plus(plus(hi,lo),out,-2))/(r*r);
  if(!bend)return [1,1];
  const delta=s2/(2*Math.abs(bend)),old=cubic(delta/(2*width*rho));
  const w=scale(weak,Math.sign(bend)),axis=[.6,0,-.8],east=[0,1,0],north=[.8,0,.6];
  const offset=h*(p[0]**2+p[1]**2),beta=Math.sqrt(h*(2-offset));
  const k=h*(3-offset)/(2-offset)*dot(axis,w);
  const gx=beta*dot(w,east)-k*p[0],gy=beta*dot(w,north)-k*p[1],mag=Math.hypot(gx,gy);
  if(delta>=2*width*mag)return [old,1];
  const t=delta/mag,ax=gx/mag,ay=gy/mag;
  const D=t-ax*p[0]-ay*p[1];
  const {correction}=totals(D,ax,ay);
  return [old,cubic(t/width)*(1+fade(t/(2*width))*correction)];
}

function half(w){
  const e=w>>10;
  assert.ok(e<31);
  return e?(1+(w&1023)/1024)*2**(e-15):w*2**-24;
}
function compare(m,a,b,want,old,candidate,codeA,codeB,code,at){
  const da=Math.abs(a-want),db=Math.abs(b-want);
  m.baseline.add(da,at);
  m.trial.add(db,at);
  m.oldFullRoots.add(old-want,at);
  m.trialFullRoots.add(candidate-want,at);
  m.baselineGap.add(old-a,at);
  m.trialGap.add(candidate-b,at);
  m.displayBefore=Math.max(m.displayBefore,Math.abs(codeA-code));
  m.displayAfter=Math.max(m.displayAfter,Math.abs(codeB-code));
  if(db<da)m.improved++;
  if(db>da)m.worse++;
  if(db>.002&&da<=.002)m.newFailures++;
  if(db>da+m.maxRegression){
    m.maxRegression=db-da;
    m.regression={at,want,before:a,after:b};
  }
}
function stats(){
  return {baseline:new Stats(),trial:new Stats(),oldFullRoots:new Stats(),trialFullRoots:new Stats(),
    baselineGap:new Stats(),trialGap:new Stats(),displayBefore:0,displayAfter:0,
    improved:0,worse:0,newFailures:0,maxRegression:0};
}
function frames(before,after){
  for(const key of ['source','probe','regions'])assert.deepEqual(before.header[key],after.header[key]);
  assert.deepEqual(before.header.builds.point,after.header.builds.point);
  assert.notEqual(before.header.builds.paired.page,after.header.builds.paired.page);
  assert.equal(after.rows.length,36);
  for(const [i,row] of after.rows.entries()){
    const prior=before.rows[i];
    assert.deepEqual(row.step,prior.step);
    for(const same of [row.general,row.storage])assert.deepEqual(row.paired,same);
    for(const field of ['ticks','state','faces','wasm','bytes'])
      assert.equal(row.paired[field],prior.paired[field]);
    assert.ok(!row.paired.adapter.fallback);
    for(const field of ['hdr','rgba']){
      // The point-light control has an unchanged program and identical
      // input state across every finite angle, including the holdout.
      assert.equal(row.point[field],prior.point[field]);
      assert.equal(row.paired[field]===prior.paired[field],!row.step.degrees);
    }
    assert.equal(row.pointSamples,prior.pointSamples);
    if(!row.step.degrees)assert.equal(row.pairedSamples,prior.pairedSamples);
  }
}
export function check({disk,ray,roots,cuts,receiver,accumulate},baseline,trial,archived){
  const read=(dir,suite)=>JSON.parse(readFileSync(join(dir,suite+'.json')));
  const scores={},fold=sweep();
  let finite=0;
  for(const suite of ['quality','holdout']){
    const before=read(baseline,suite),after=read(trial,suite);
    frames(before,after);
    for(const [idx,{step,pairedSamples}] of after.rows.entries()){
      if(!step.degrees)continue;
      finite++;
      const bytes=Buffer.from(before.rows[idx].pairedSamples,'base64'),next=Buffer.from(pairedSamples,'base64');
      const diameter=step.degrees*pi/180,h=1-Math.cos(diameter/2),rho=Math.sin(diameter/2);
      let cursor=0;
      for(const [x0,y0,x1,y1] of after.header.regions)for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++,cursor+=9){
        const truth=disk(x,y,{...step,diameter});
        const v=receiver(x,y,step),old=[0,0,0],candidate=[0,0,0];
        for(const p of nodes){
          const offset=h*(p[0]**2+p[1]**2),r=Math.sqrt(h*(2-offset));
          const X=-.6*(1-offset)-.8*r*p[1],Y=-r*p[0];
          for(const u of roots(v.px,Y,X,cuts(v.px,Y))){
            const q=ray(v.px,u,Y);
            if(v.stop&&Math.abs(q.stop-v.stop)<.18)continue;
            const [a,b]=filters(ray,v.px,[-q.x,-Y,-q.z],h,rho,p);
            const weight=q.Z*q.dXdr/Math.abs(q.dXdu)/(N*(1-.5*h));
            accumulate(old,v,q,Y,weight*a,false);
            accumulate(candidate,v,q,Y,weight*b,false);
          }
        }
        for(const tag of ['all','deg'+step.degrees,'stop'+step.stop]){
          const m=scores[tag]??=stats();
          for(let k=0;k<3;k++){
            const at=[x,y,k,step.degrees,step.angle,step.stop];
            const a=half(bytes.readUInt16LE(cursor+2*k)),b=half(next.readUInt16LE(cursor+2*k));
            compare(m,a,b,truth[k],old[k],candidate[k],bytes[cursor+6+k],next[cursor+6+k],
              displayed(x,y,truth[k]),at);
          }
        }
      }
      assert.equal(cursor,bytes.length);
      assert.equal(cursor,next.length);
    }
  }
  const m=scores.all;
  assert.equal(finite,48);
  assert.equal(m.baseline.over,3796);
  assert.equal(m.baseline.n,11520);
  assert.ok(m.baselineGap.max<.0007);
  assert.ok(m.trialFullRoots.max<.08&&m.trialFullRoots.sum/m.trialFullRoots.n<.0023);
  if(archived){
    assert.equal(m.trial.over,2731);
    assert.equal(m.displayBefore,21);
    assert.equal(m.displayAfter,15);
    assert.ok(m.trial.max<.08&&m.trial.sum/m.trial.n<.0024);
    assert.deepEqual([m.improved,m.worse,m.newFailures],[3131,532,223]);
    assert.deepEqual(m.regression.at,[164,90,1,2,30,3]);
    assert.ok(m.maxRegression>.055&&m.trialGap.max<.0008);
  }
  for(const {baseline,trial} of Object.values(scores))
    assert.ok(trial.over<baseline.over&&trial.sum<baseline.sum&&trial.max<baseline.max);
  return {states:72,finite,fold,scores};
}
