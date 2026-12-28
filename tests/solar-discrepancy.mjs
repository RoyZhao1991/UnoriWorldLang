// node tests/solar-discrepancy.mjs
// Independent paraxial reference: a uniformly illuminated unit disk cut
// by a straight edge. No scene, shader, or capture enters this calculation.
import assert from 'node:assert/strict';

const pi=Math.PI,step=pi/4;
const radii=[-1,1].map(sign=>Math.sqrt(.5+sign/(2*Math.sqrt(3))));
const area=t=>(Math.acos(t)-t*Math.sqrt(1-t*t))/pi;
const octagons=radii.map((r,i)=>Array.from({length:8},(_,k)=>{
  const a=(k+(i?1:-1)/4)*step;
  return [r*Math.cos(a),r*Math.sin(a)];
}));
const points=octagons.flat();

// For a fixed orientation the extreme errors occur immediately before or
// after a node crosses the edge. Between rank changes each such threshold
// is a sinusoid, so only stationary projections and ties need checking.
function completeLimit(){
  let worst=0;
  for(const [x,y] of points){
    const angles=[Math.atan2(y,x),...points.map(([u,v])=>Math.atan2(x-u,v-y))];
    for(const a of angles){
      const projections=points.map(([u,v])=>u*Math.cos(a)+v*Math.sin(a)).sort((a,b)=>b-a);
      for(const [j,t] of projections.entries()){
        const exact=area(t);
        worst=Math.max(worst,Math.abs(j/16-exact),Math.abs((j+1)/16-exact));
      }
    }
  }
  return worst;
}

// In the middle of a staggered transition each octagon can have its own
// phase. Possible counts are floor and ceil of the arc length in cells.
// On each open interval below the counts are constant and area is monotone.
// The endpoint limits therefore suffice, even for exactly coincident rays.
function staggeredLimit(){
  const cuts=[0,1,...radii.flatMap(r=>[0,1,2,3].map(k=>r*Math.cos(k*pi/8)))].sort((a,b)=>a-b);
  let worst=0;
  for(let i=1;i<cuts.length;i++){
    const lo=cuts[i-1],hi=cuts[i],mid=(lo+hi)/2;
    const cells=radii.map(r=>2*Math.acos(Math.min(1,mid/r))/step);
    for(const round of [Math.floor,Math.ceil]){
      const estimate=(round(cells[0])+round(cells[1]))/16;
      worst=Math.max(worst,Math.abs(estimate-area(lo)),Math.abs(estimate-area(hi)));
    }
  }
  return worst;
}

function ramp(z,start,width=.05){
  const t=Math.max(0,Math.min(1,(z-start)/width));
  return t*t*(3-2*t);
}
const grid={orientationsPerChart:48,thresholds:80,latitudes:21};
const latitudes=Array.from({length:grid.latitudes},(_,i)=>(850+5*i)/1000);
const orientations=Array.from({length:grid.orientationsPerChart},(_,i)=>{
  // Eightfold symmetry reduces each chart's phase relative to the edge
  // to one sector. Varying sun azimuth permits any relative chart phase.
  const a=(i+.5)*step/grid.orientationsPerChart;
  return octagons.map(ring=>ring.map(([x,y])=>x*Math.cos(a)+y*Math.sin(a)));
});
const variants={
  switch:z=>[+(z>.9),+(z>.9)],
  staggered:z=>[ramp(z,.85),ramp(z,.9)],
  reversed:z=>[ramp(z,.9),ramp(z,.85)],
  full:z=>[ramp(z,.875),ramp(z,.875)],
  wide:z=>[ramp(z,.85,.1),ramp(z,.85,.1)]
};

function evaluate(weights){
  const pairs=latitudes.map(weights);
  let count=0,absolute=0,squared=0,max=0,above=0,maxExcess=0;
  for(let it=0;it<grid.thresholds;it++){
    // Negative cuts give the same absolute error by central symmetry.
    const t=(it+.5)/grid.thresholds,exact=area(t);
    const counts=orientations.map(pair=>pair.map(ring=>ring.filter(x=>x>t).length));
    for(const [zi,zo] of counts)for(const [yi,yo] of counts){
      const bound=Math.max(Math.abs((zi+zo)/16-exact),Math.abs((yi+yo)/16-exact));
      for(const [a,b] of pairs){
        // Each node retains 1/16 total mass, including in the overlap.
        const value=(zi+zo+a*(yi-zi)+b*(yo-zo))/16;
        const error=Math.abs(value-exact);
        count++;
        absolute+=error;
        squared+=error*error;
        max=Math.max(max,error);
        if(error>bound+1e-12)above++;
        maxExcess=Math.max(maxExcess,error-bound);
      }
    }
  }
  return {count,mae:absolute/count,rms:Math.sqrt(squared/count),max,
    worseThanBoth:above,worseFraction:above/count,maxExcess};
}

const limits={complete:completeLimit(),staggered:staggeredLimit()};
const results=Object.fromEntries(Object.entries(variants).map(([name,f])=>[name,evaluate(f)]));
assert.ok(Math.abs(limits.complete-.1407337632255324)<1e-12);
assert.ok(Math.abs(limits.complete-limits.staggered)<1e-12);
for(const [name,row] of Object.entries(results)){
  assert.equal(row.count,3_870_720);
  assert.ok(row.max<=limits.staggered+1e-12);
  if(name==='staggered'||name==='reversed'){
    assert.ok(row.worseThanBoth>0);
    assert.ok(Math.abs(row.maxExcess-1/16)<1e-12);
  }else{
    assert.equal(row.worseThanBoth,0);
    assert.ok(row.maxExcess<1e-12);
  }
}
// These comparisons are statements about this grid, not an error ordering
// for every edge or a prediction of a particular workload's performance.
assert.ok(results.full.mae<results.staggered.mae&&results.staggered.mae<results.switch.mae);
assert.ok(results.full.rms<results.staggered.rms&&results.staggered.rms<results.switch.rms);
console.log(JSON.stringify({grid,limits,results},null,2));
