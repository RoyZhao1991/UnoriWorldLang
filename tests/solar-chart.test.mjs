// Independent CPU geometry, using the compiler's unrotated quadrature nodes.
// This tests the chart construction, not WGSL execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {diskQuadrature,solarCharts} from '../src/solar-disk.mjs';

const nodes=diskQuadrature(),pi=Math.PI;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const unit=a=>a.map(v=>v/Math.hypot(...a));
const ray=(r,z,az)=>[r*Math.cos(az),r*Math.sin(az),z];
const latitude=(z,az)=>ray(Math.sqrt(1-z*z),z,az);
const meridian=az=>[-Math.sin(az),Math.cos(az),0];
function smooth(a,b,x){
  const t=Math.min(1,Math.max(0,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
function rule(d,mode='full'){
  const a=Math.abs(d[2]),points=[];
  for(const [id,[x,y,u]] of nodes.entries()){
    const inner=u<.5;
    let w=smooth(.875,.925,a);
    if(mode==='rings')w=inner?smooth(.85,.90,a):smooth(.90,.95,a);
    if(mode==='switch')w=+(a>.90);
    if(mode==='polar')w=0;
    if(mode==='y')w=1;
    if(mode==='quarters'){
      const band=(inner?0:2)+id%2;
      const edges=[.85,.875,.90,.925,.95];
      w=smooth(edges[band],edges[band+1],a);
    }
    for(const [weight,pole] of [[1-w,[0,0,1]],[w,[0,1,0]]]){
      if(!weight)continue;
      const q=cross(pole,d);
      const east=Math.hypot(...q)?unit(q):[1,0,0],north=cross(d,east);
      if(mode==='full')assert.ok(Math.hypot(...q)>.379,'active chart at singularity');
      const v=east.map((t,i)=>t*x+north[i]*y);
      points.push({id,u,v,weight:weight/16});
    }
  }
  return points;
}
function distinct(points){
  const seen=[];
  for(const p of points){
    if(!seen.some(q=>p.u===q.u&&dot(p.v,q.v)>1-1e-14))seen.push(p);
  }
  return seen.length;
}
function direction(d,{v,u},h){
  const r=Math.sqrt(u*h*(2-u*h));
  return d.map((x,i)=>(1-u*h)*x+r*v[i]);
}
const half=.53*pi/360,height=2*Math.sin(half/2)**2;

// cos(theta) is uniform on [1-h,1]. Conditional on theta the tangent
// direction has covariance (I-dd^T)/2 and vanishing odd moments.
function checkMoments(d,points,h){
  const m1=1-h/2,m2=1-h+h*h/3,m3=1-1.5*h+h*h-h**3/4;
  const plane=(i,j)=>((i===j?1:0)-d[i]*d[j])/2;
  const beams=points.map(p=>({w:p.weight,s:direction(d,p,h)}));
  const error=(f,want)=>Math.abs(beams.reduce((sum,{w,s})=>sum+w*f(s),0)-want);
  let worst=error(()=>1,1);
  for(let i=0;i<3;i++){
    worst=Math.max(worst,error(s=>s[i],d[i]*m1));
    for(let j=i;j<3;j++){
      worst=Math.max(worst,error(s=>s[i]*s[j],d[i]*d[j]*m2+plane(i,j)*(1-m2)));
      for(let k=j;k<3;k++){
        const t=d[i]*plane(j,k)+d[j]*plane(i,k)+d[k]*plane(i,j);
        worst=Math.max(worst,error(s=>s[i]*s[j]*s[k],d[i]*d[j]*d[k]*m3+t*(m1-m3)));
      }
    }
  }
  return worst;
}

test('07.03 full solar charts retain both rings and all cap moments through degree three',t=>{
  assert.deepEqual(solarCharts,[.875,.925]);
  assert.equal(nodes.length,16);
  for(const side of [-1,1]){
    const u=.5+side*.5/Math.sqrt(3);
    assert.equal(nodes.filter(p=>Math.abs(p[2]-u)<1e-14).length,8);
  }
  let worst=0;
  for(const sign of [-1,1])for(const a of [0,.8,.85,.875,.87501,.89999,.9,.90001,.92499,.925,.95,.99,1]){
    const active=a>.875&&a<.925;
    for(let j=0;j<16;j++){
      const d=latitude(sign*a,j*pi/8),points=rule(d);
      assert.equal(points.length,active?32:16);
      assert.ok(distinct(points)>=16);
      const mass=new Float64Array(16);
      for(const {id,weight,v} of points){
        assert.ok(weight>0&&weight<=1/16);
        mass[id]+=weight;
        assert.ok(Math.abs(dot(v,d))<1e-14&&Math.abs(dot(v,v)-1)<1e-14);
      }
      for(const w of mass)assert.ok(Math.abs(w-1/16)<1e-15);
      for(const h of [height,.03,.5,.95])worst=Math.max(worst,checkMoments(d,points,h));
    }
  }
  assert.ok(worst<1e-13);
  t.diagnostic(JSON.stringify({maxMomentError:worst}));
});

// Return a visible count on the original scale of sixteen. During a
// transition individual nodes carry complementary fractional weights.
function visible(d,axis,mode,threshold=.5){
  return rule(d,mode).reduce((sum,p)=>
    sum+(dot(direction(d,p,height),axis)>threshold*Math.sin(half)?16*p.weight:0),0);
}
test('07.03 a fixed edge exposes the old chart switch and axial fallback',()=>{
  for(const [sign,degrees] of [[1,22.5],[-1,30],[1,15]]){
    const az=degrees*pi/180,axis=meridian(az);
    const seq=[.899999,.900001].map(z=>latitude(sign*z,az));
    const pole=[-1e-8,0,1e-8].map(s=>ray(s,sign*Math.sqrt(1-s*s),az));
    const arc=Array.from({length:9},(_,i)=>ray(1e-12,sign,az+i*pi/32));
    const counts=(path,mode)=>path.map(d=>visible(d,axis,mode));
    assert.deepEqual(counts(seq,'switch'),[2,3]);
    if(degrees!==22.5)assert.deepEqual(counts(pole,'polar'),[2,3,2]);
    assert.ok(new Set(counts(arc,'polar')).size>1);
    const [a,b]=counts(seq,'full');
    assert.ok(Math.abs(a-2.5)<3.1e-5&&Math.abs(b-2.5)<3.1e-5);
    assert.equal(new Set(counts([...pole,...arc],'full')).size,1);
  }
});

// Integrate the absolute difference of the two projected empirical CDFs.
// This measures movement of the entire discrete distribution, including
// very small weights. Co-moving axes remove the rigid rotation of the cap.
function distance(z,eps,az,b,mode){
  function project(s){
    const d=latitude(z+s*eps,az),e=meridian(az),n=cross(d,e);
    const axis=e.map((x,i)=>x*Math.cos(b)+n[i]*Math.sin(b));
    return rule(d,mode).map(p=>[dot(p.v,axis)*Math.sqrt(p.u),s*p.weight]);
  }
  const events=[...project(-1),...project(1)].sort((a,b)=>a[0]-b[0]);
  let prev=-1,sum=0,area=0;
  for(const [x,w] of events){area+=Math.abs(sum)*(x-prev);sum+=w;prev=x;}
  return area;
}
test('07.03 projected distributions converge at both chart boundaries and the old switch',t=>{
  const reports=[];
  for(const eps of [1e-5,1e-7,1e-9]){
    let old=0,full=0;
    for(const sign of [-1,1])for(const z of [.85,.875,.90,.925,.95])
      for(let i=0;i<16;i++)for(let j=0;j<8;j++){
        const delta=mode=>distance(sign*z,eps,pi*i/16,pi*j/8,mode);
        old=Math.max(old,delta('switch'));full=Math.max(full,delta('full'));
      }
    // max smoothstep slope is 30. A two-sided probe can differ by
    // 60*eps in weight, times the projected distance between charts.
    assert.ok(old>.07&&full<10*eps);
    reports.push({eps,old,full});
  }
  t.diagnostic(JSON.stringify(reports));
});

test('07.03 staggered quarter rings can collide, true edge crossings remain discrete',()=>{
  // tan(relative angle)=cot(az)/z. An odd multiple of 45 degrees
  // superposes the two four-point subsets in the partially switched ring.
  const clash=latitude(.875,Math.atan(1/.875));
  assert.equal(distinct(rule(clash,'quarters')),12);
  assert.ok(distinct(rule(clash))>=16);
  const az=.143,d=latitude(.6,az),axis=meridian(az);
  const edge=dot(direction(d,rule(d)[0],height),axis)/Math.sin(half);
  assert.deepEqual([-1e-8,1e-8].map(e=>visible(d,axis,'full',edge+e)),[4,3]);
});

test('07.03 switching rings separately breaks cancellation at a moving straight edge',()=>{
  // The Z chart sees 4 inner + 3 outer samples. The Y chart sees 3 + 4.
  // A staggered switch at |z|=.9 uses Y inner and Z outer, giving just 6.
  const az=pi/6,b=pi/36,e=meridian(az);
  for(const z of [.875,.88,.89,.90,.91,.92,.925]){
    const d=latitude(z,az),n=cross(d,e);
    const axis=e.map((x,i)=>x*Math.cos(b)+n[i]*Math.sin(b));
    const count=mode=>visible(d,axis,mode,.1);
    const p=count('polar'),y=count('y'),f=count('full');
    const w=smooth(.875,.925,z);
    assert.ok(Math.abs(f-((1-w)*p+w*y))<1e-13);
    if(z===.90){
      assert.deepEqual([p,y,count('rings')],[7,7,6]);
      assert.ok(Math.abs(f-7)<1e-13);
    }
  }
});
