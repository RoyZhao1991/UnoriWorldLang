// node --test tests/fold-flux-reference.test.mjs
// CPU only. No compiler, GPU capture, renderer or archived observations.
import test from 'node:test';
import assert from 'node:assert/strict';
import {reference,samples} from './fold-flux-reference.mjs';
import {forward,target,witnesses} from './triptych-reference.mjs';

const points=samples();
const solved=new Map();
function sample(w,t,x,y){
  const point=points.find(p=>p.w===w&&p.t===t&&p.x===x&&p.y===y);
  assert.ok(point,'missing sample '+[w,t,x,y]);
  if(!solved.has(point))solved.set(point,reference(x,y,w,point.seconds));
  return solved.get(point);
}

function check(r,n){
  const id=[r.width,r.seconds,r.x,r.y].join('/');
  assert.equal(r.complete,true,id);
  assert.deepEqual(r.unresolved,[],id);
  assert.equal(r.roots.length,n,id);
  assert.equal(r.degree,1,id);
  assert.ok(r.margin>0,id);
  assert.equal(r.roots.filter(p=>p.jacobian<0).length,(n-1)/2,id);
  const [x,y]=target(r.x,r.y,r.width);
  for(const p of r.roots){
    const [lo,hi]=p.jacobianRange;
    assert.ok(lo*hi>0&&lo<=p.jacobian&&p.jacobian<=hi,id);
    assert.ok(p.box.every(([a,b],i)=>a<=p.exit[i]&&p.exit[i]<=b&&b-a<1e-9),id);
    assert.ok(p.flux>0&&p.rgb.every(v=>v>0),id);
    const q=forward(p.exit[0],p.exit[1],r.seconds);
    assert.ok(Math.hypot(q.receiver[0]-x,q.receiver[1]-y)<1e-11,id);
  }
  for(const [j,v] of r.rgb.entries()){
    const [lo,hi]=r.rgbRange[j];
    assert.ok(lo>0&&lo<=v&&v<=hi&&(hi-lo)/v<1e-5,id);
    assert.equal(v,r.roots.reduce((s,p)=>s+p.rgb[j],0));
  }
}

// Differentiate actual screen intercepts instead of interval expressions.
// Richardson extrapolation removes the leading central-difference error.
function measuredArea([u,v],seconds){
  function column(i){
    function at(h){
      return forward(i?u:u+h,i?v+h:v,seconds).receiver;
    }
    function slope(h){
      const a=at(-h),b=at(h);
      return [(b[0]-a[0])/(2*h),(b[1]-a[1])/(2*h)];
    }
    const fine=slope(2**-15),coarse=slope(2**-14);
    return fine.map((v,j)=>(4*v-coarse[j])/3);
  }
  const a=column(0),b=column(1);
  return a[0]*b[1]-a[1]*b[0];
}

test('07.03 isolated folds cover the two original pixels and the geometry-selected strata',t=>{
  assert.equal(points.length,33);
  assert.deepEqual(points.slice(0,2).map(({w,t,x,y})=>[w,t,x,y]),[[640,0,511,29],[320,0,140,29]]);
  assert.equal(points.filter(p=>p.holdout).length,8);
  const strata=new Set();
  let closest=Infinity,worstArea=0,boxes=0;
  for(const [i,{w,t,x,y,holdout}] of points.entries()){
    const [,py]=target(x,y,w);
    assert.ok(py>=.4&&py<=.66);
    assert.equal(holdout,w===1280);
    if(i>=2)strata.add([w,Math.floor(4*x/w),+(py>=.53)].join('/'));
    const r=sample(w,t,x,y);
    check(r,3);
    boxes+=r.boxes;
    closest=Math.min(closest,r.separation);
    for(const p of r.roots){
      const j=measuredArea(p.exit,r.seconds);
      worstArea=Math.max(worstArea,Math.abs(j/p.jacobian-1));
    }
  }
  assert.equal(strata.size,31);
  assert.ok(closest>.005&&worstArea<1e-7);
  // Absolute linear RGB controls catch common factors omitted at every root.
  for(const [r,expected] of [
    [sample(640,0,511,29),[3.08343462,7.22172529,11.05208138]],
    [sample(320,0,140,29),[29.18843128,68.36234858,104.62129329]]
  ])assert.ok(r.rgb.every((v,j)=>Math.abs(v/expected[j]-1)<1e-7));
  t.diagnostic(JSON.stringify({boxes,closest,worstArea}));
});

test('07.03 ordinary Cobalt pixels remain single-root under the same isolation rules',()=>{
  for(let y=7;y<=35;y+=7)for(let x=10;x<=310;x+=60){
    const r=reference(x,y);
    check(r,1);
    assert.equal(r.separation,null);
  }
});

test('07.03 a sparse 5 by 5 solve misses a distinct, bright branch',()=>{
  const r=sample(1280,87,720,112);
  const sparse=witnesses(r.x,r.y,r.width,r.seconds);
  assert.equal(sparse.length,2);
  const missed=r.roots.filter(p=>!sparse.some(q=>
    Math.hypot(q.exit[0]-p.exit[0],q.exit[1]-p.exit[1])<1e-7));
  assert.equal(missed.length,1);
  assert.ok(missed[0].rgb[2]>17&&missed[0].rgb[2]<18);
  const blue=sparse.reduce((s,p)=>s+p.rgb[2],0);
  assert.ok(blue<.51*r.rgbRange[2][0]);
});

test('07.03 time perturbation creates two opposite orientations at the fold',()=>{
  const at=sample(1280,37,538,27);
  const before=reference(at.x,at.y,at.width,at.seconds-2e-4);
  const after=reference(at.x,at.y,at.width,at.seconds+1e-4);
  check(before,1);
  check(at,3);
  check(after,3);
  assert.ok(at.separation<after.separation);
  assert.ok(at.rgbRange[2][0]>after.rgbRange[2][1]);
  assert.ok(after.rgbRange[2][0]>before.rgbRange[2][1]);
});

test('07.03 incomplete near-fold enclosures cannot count as a single-root solution',()=>{
  const {x,y,width,seconds}=sample(1280,37,538,27);
  const t=seconds-1e-4;
  const near=reference(x,y,width,t);
  const paths=witnesses(x,y,width,t);
  assert.equal(paths.length,3);
  // Two roots approach the enclosure-width limit. If a tighter solver
  // certifies them in future it must return all three. Otherwise each
  // missing witness must be explicitly covered by an unresolved box.
  if(near.complete)check(near,3);
  else assert.ok(near.unresolved.length>0);
  for(const p of paths){
    if(near.roots.some(q=>Math.hypot(q.exit[0]-p.exit[0],q.exit[1]-p.exit[1])<1e-7))continue;
    assert.ok(near.unresolved.some(box=>box.every(([a,b],i)=>a<=p.exit[i]&&p.exit[i]<=b)));
  }
});

test('07.03 the accumulated f32 clock matters even when root count is unchanged',()=>{
  const at=sample(1920,63,514,128);
  assert.equal(at.seconds,1.049999713897705);
  const ideal=reference(at.x,at.y,at.width,63/60);
  check(at,3);
  check(ideal,3);
  assert.ok(at.rgbRange[2][0]-ideal.rgbRange[2][1]>.04);
});
