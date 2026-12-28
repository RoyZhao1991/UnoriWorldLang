// node tests/continuation/forward-map.mjs
// Deterministic CPU experiment. Binary64 point-light mapping, two
// crossings, interior of Cobalt. No renderer, file writes or GPU timings.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {forward,target} from '../triptych-reference.mjs';
import {reference,samples} from '../fold-flux-reference.mjs';
import {critical,seams} from './critical.mjs';
import {mapField} from './forward-field.mjs';

const {min,max,abs,hypot,sin,cos}=Math;
export function cobalt(seconds,options={}){
  assert.ok(seconds>=0&&seconds<=6.001);
  // Exit plane z=8. For any possible receiver |px| < 1.246. With raw
  // slope limits (.01184,.01312), Snell bounds the horizontal shift
  // relative to the flat pane by .056. Clip y at both entrance and exit.
  const a=.033*sin(.52*seconds),tx=3*cos(a);
  const bounds={u0:tx-1.31,u1:tx+1.31,v0:.31,v1:.89-2*.6*sin(a)/Math.sqrt(1.89)};
  const field=mapField({...bounds,evaluate:(u,v)=>forward(u,v,seconds)},options);
  return {...field,bounds};
}

// Sum positive power even when the projected area has negative sign.
export function color(q,x,y){
  const [a,b,c]=q.outgoing,eye=hypot(x,y,13.996);
  const edge=.8*(1+(x*a+y*b+13.996*c)/eye)-.5;
  const diffuse=(1+edge*(1-13.996/eye)**5)*(1+edge*(1-c)**5);
  const flux=1.65*.8*q.pass/abs(q.jacobian);
  return [.62,.23,.035].map(k=>.82*diffuse*flux*Math.exp(-k*q.distance));
}

function fixtures(){
  // Same 34 positions as fold-flux/transport, including its extra fold.
  const folds=[...samples(),{w:320,x:289,y:22,t:0,seconds:0}];
  const rows=[];
  function add(kind,x,y,w,t,seconds){
    const r=reference(x,y,w,seconds);
    assert.ok(r.complete&&r.degree===1&&r.margin>0);
    if(kind==='folds')assert.equal(r.roots.length,3);
    if(kind==='ordinary')assert.equal(r.roots.length,1);
    rows.push({kind,w,t,...r});
  }
  for(const {x,y,w,t,seconds} of folds)add('folds',x,y,w,t,seconds);
  for(const r of [...critical(),...seams()])rows.push({...r,kind:'critical'});
  for(let y=7;y<=35;y+=7)for(let x=10;x<=310;x+=60)add('ordinary',x,y,320,0,0);
  // Eight independent pixels per distinct light state. Select in screen
  // space before any map queries, without accepting/rejecting by result.
  let seed=739391;
  function next(n){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(n*seed/2**32);
  }
  const times=new Map(rows.map(r=>[r.seconds,r.t]));
  for(const [s,t] of times)for(const w of [320,640,1280,1920]){
    const ys=[];
    for(let y=0;y<w*9/32;y++){
      const [,py]=target(0,y,w);
      if(py>=.4&&py<=.66)ys.push(y);
    }
    for(let i=0;i<2;i++)add('random',next(w),ys[next(ys.length)],w,t,s);
  }
  return rows;
}

const inside=(v,[lo,hi])=>v>=lo&&v<=hi;
function measure(field,r){
  const {kind,w,t,x,y}=r,[px,py]=target(x,y,w);
  const {roots,...cost}=field.query(px,py);
  // An accepted path accounts for one terminal evaluation in addition
  // to all actual Newton corrections, with no reference in the loop.
  assert.equal(cost.seeds,roots.length+cost.rejects+cost.duplicates);
  if(!cost.rejects)assert.equal(cost.evals,cost.corrections+cost.seeds);
  const rgb=[0,0,0],unused=new Set(r.roots);
  let position=0,residual=0,outsideBoxes=0;
  const branches=roots.map(p=>{
    const match=[...unused].find(q=>inside(p.u,q.box[0])&&inside(p.v,q.box[1]));
    if(!match)outsideBoxes++;
    else{
      unused.delete(match);
      position=max(position,hypot(p.u-match.exit[0],p.v-match.exit[1]));
      assert.ok(inside(p.jacobian,match.jacobianRange??match.determinant));
    }
    const energy=color(p,px,py);
    energy.forEach((v,k)=>rgb[k]+=v);
    residual=max(residual,p.residual);
    return [p.u,p.v,p.jacobian,p.iterations];
  });
  const matches=r.roots.length-unused.size;
  const relative=max(...rgb.map((v,k)=>abs(v/r.rgb[k]-1)));
  const insideRGB=rgb.every((v,k)=>inside(v,r.rgbRange[k]));
  return {kind,w,t,x,y,...cost,expected:r.roots.length,matches,outsideBoxes,
    position,residual,relative,insideRGB,rgb,rgbRange:r.rgbRange,branches};
}

function stats(rows,keys){
  const data={count:rows.length};
  for(const key of keys){
    const a=rows.map(r=>r[key]).sort((a,b)=>a-b);
    const total=a.reduce((sum,v)=>sum+v,0);
    data[key]={total,mean:total/a.length,p95:a[Math.ceil(.95*a.length)-1],max:a.at(-1)};
  }
  return data;
}
function summarize(rows){
  const out=stats(rows,['bucketRefs','boxTests','tests','seeds','predictors','corrections','verified',
    'evals','rejects','duplicates']);
  for(const key of ['expected','matches','outsideBoxes'])out[key]=rows.reduce((sum,r)=>sum+r[key],0);
  for(const key of ['residual','position','relative'])out[key]=max(...rows.map(r=>r[key]));
  out.outsideRGB=rows.filter(r=>!r.insideRGB).length;
  out.negative=rows.flatMap(r=>r.branches).filter(b=>b[2]<0).length;
  return out;
}
export function experiment(options={}){
  const src=fixtures(),frames=[],rows=[];
  let config;
  for(const seconds of new Set(src.map(r=>r.seconds))){
    const field=cobalt(seconds,options);
    config=field.config;
    const group=src.filter(r=>r.seconds===seconds).map(r=>measure(field,r));
    frames.push({seconds,t:group[0].t,bounds:field.bounds,...field.stats,points:group.length,
      query:group.reduce((totals,r)=>{
        for(const k of ['boxTests','tests','predictors','corrections','verified','evals'])
          totals[k]=(totals[k]??0)+r[k];
        return totals;
      },{})});
    rows.push(...group);
  }
  const summary={};
  for(const kind of ['folds','critical','ordinary','random']){
    summary[kind]=summarize(rows.filter(r=>r.kind===kind));
  }
  const build=stats(frames,['vertices','leaves','triangles','collapsed','refs','buckets','maxBucket','splits']);
  const legend={
    branches:['exitX','exitY','signedJacobian','NewtonUpdates'],
    vertices:'forward calls during construction per light state',
    refs:'projected triangle references across receiver bins before partitioning',
    boxTests:'bin tree nodes and triangle bounds tested',
    tests:'triangle barycentric tests after box rejection',
    predictors:'quadratic guesses using stored derivatives',
    corrections:'Newton updates with an original field evaluation',
    verified:'distinct roots passing terminal residual, orientation and aperture checks',
    evals:'all query field evaluations, including terminal and rejected attempts',
    matches:'one-to-one matches in independent exit and Jacobian intervals',
    relative:'maximum channel error relative to the independent HDR reference'
  };
  return {config,legend,build,summary,frames,rows};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=experiment();
  console.log(JSON.stringify(result));
  const {folds,critical,ordinary,random}=result.summary;
  assert.deepEqual([folds.count,critical.count,ordinary.count,random.count],[34,5,30,80]);
  for(const r of result.rows){
    assert.ok(r.matches===r.expected&&!r.outsideBoxes&&r.insideRGB,JSON.stringify(r));
  }
}
