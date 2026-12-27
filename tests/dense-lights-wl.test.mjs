import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {ports} from '../runtime/ports.js';
import {lightClusters,fillLightClusters} from '../runtime/cinema.js';
import {ROOT,VIEW,diagnose,rng} from './util.mjs';

const program=name=>join(ROOT,'acceptance/07',name+'.wl');
test('07.06 exact ownership, capacity and active prefix of the WL table',()=>{
  const c=compile(program('dense-lights'),{verify:validate,release:true,portable:true});
  assert.equal(c.proof.ok,true);
  const p=instantiate(c),{capacity,count,addr}=c.meta.cinemaLights;
  p.init();
  assert.equal(capacity,4096);
  assert.equal(p.i32[count>>2],193);
  const api=ports(p).api;
  for(const n of [0,1,47,48,49,193,4096]){
    const run=folded=>{
      api.write({count:n,folded,speed:0,blocker:false});p.tick();
      const groups=new Map();
      for(let j=0;j<p.i32[count>>2];j++){
        const k=(addr>>2)+8*j,key=p.f32.subarray(k,k+4).join('/');
        const row=groups.get(key)??[0,0,0];
        for(let i=0;i<3;i++)row[i]+=p.f32[k+4+i];
        groups.set(key,row);
      }
      return groups;
    };
    const dense=run(false);assert.equal(p.i32[count>>2],n);
    const folded=run(true);assert.equal(p.i32[count>>2],Math.min(5,n));
    assert.deepEqual([...dense.keys()],[...folded.keys()]);
    for(const [k,sum] of dense)for(let i=0;i<3;i++)assert.ok(Math.abs(sum[i]-folded.get(k)[i])<1e-7);
  }
  const shadow=compile(program('offscreen-shadow'),{verify:validate,release:true,portable:true});
  const q=instantiate(shadow);q.init();q.view(0,320,180);
  assert.equal(q.i32[shadow.meta.layout.stats.addr>>2],1);
  assert.ok(shadow.meta.layout.ray_colors);
});

test('07.06 malformed light bindings fail before rendering',()=>{
  const scene='cinema{lights:"lamps",lightCount:"used"}\nstate used:i32=0\nstate lamps:[vec4;2]=[vec4(0.0);2]\n';
  for(const code of [
    scene.replace(',lightCount:"used"',''),scene.replace('lights:"lamps",',''),
    scene.replace('lamps"','missing"'),scene.replace('used:i32=0','used:f32=0.0'),
    scene.replaceAll(';2]', ';3]'),scene.replaceAll(';2]', ';8194]'),scene.replaceAll('vec4','vec3')
  ])assert.ok(diagnose(code+VIEW).some(d=>d.code==='E0260'),code);
});

function frame(w,h){
  const F=new Float32Array(32);
  F[0]=h/w;F[5]=1;F[14]=1;F[31]=.1;
  return F;
}
function selected(grid,n,px,py,z){
  const {indices:a,nx,ny,inline,start,dz}=grid,stride=Math.ceil(n/32);
  const x=px>>5,y=py>>5,d=Math.min(7,Math.max(0,Math.floor((z-start)*dz)));
  const base=49*((d*ny+y)*nx+x);
  const ids=Array.from(a.subarray(base+1,base+1+Math.min(a[base],48)));
  if(a[base]>48){
    // Independent per-ID decode. Verify the cluster's count, inline prefix
    // and complete mask against the actual lossless source set.
    const all=[];
    for(let id=0;id<n;id++){
      const word=inline+(id>>5),bit=1<<(id&31);
      if((a[word+x*stride]&a[word+(nx+y)*stride]&a[word+(nx+ny+d)*stride]&bit)!==0)all.push(id);
    }
    assert.deepEqual(ids,all.slice(0,48));
    assert.equal(all.length,a[base]);
    return all;
  }
  return ids;
}

test('07.06 dense per-cluster counts include sparse high IDs, no duplicates or stale bits after shrink',()=>{
  const grid=lightClusters(65,63),F=frame(65,63),source=new Float32Array(4096*8),metrics={};
  for(const n of [4096,31,32,33,47,48,49,127,128,129,130,4096,0]){
    const expect=[];
    for(let i=0;i<n;i++){
      const inside=i%7!==0;
      if(inside)expect.push(i);
      source.set([inside?0:25,0,2,1.2,1,1,1,0],i*8);
    }
    fillLightClusters(grid,F,source.subarray(0,n*8),metrics);
    assert.equal(metrics.peakCandidates,expect.length);
    assert.equal(metrics.droppedEntries,0);
    if(n)assert.deepEqual(selected(grid,n,32,32,2),expect);
  }
});

test('07.06 exact f64 full scan agrees with masked shading for 4096 nonuniform lights at screen and slice boundaries',t=>{
  const w=319,h=181,grid=lightClusters(w,h),F=frame(w,h),metrics={};
  const n=4096,data=new Float32Array(n*8),random=rng(12345);
  for(let i=0;i<n;i++){
    const z=random()*12-2;
    data.set([(random()-.5)*18,(random()-.5)*12,z,.05+random()*3,
      random(),random(),random(),0],i*8);
  }
  // Behind-eye center with a large sphere; outside-screen center reaching in.
  data.set([0,0,-1,4,1,1,1,0, 3,0,.6,6,1,1,1,0]);
  fillLightClusters(grid,F,data,metrics);
  const all=Array.from({length:n},(_,i)=>i);
  let samples=0,lit=0,fullTests=0,maskedTests=0;
  for(const x of [0,31,32,127,128,159,w-1])for(const y of [0,31,32,90,h-1]){
    for(const z of [.101,.5,2,5,...Array.from({length:7},(_,i)=>grid.start+(i+1)/grid.dz)]){
      const px=(2*(x+.5)/w-1)*z/F[0],py=(1-2*(y+.5)/h)*z;
      function shade(ids){
        const result=[0,0,0];
        for(const i of ids){
          const k=i*8,dx=data[k]-px,dy=data[k+1]-py,dz=data[k+2]-z;
          const d=Math.hypot(dx,dy,dz);
          if(d>=data[k+3]||dz>=0)continue;
          const gain=-dz/d*(1-(d/data[k+3])**4)**2/(.35+d*d);
          for(let j=0;j<3;j++)result[j]+=gain*data[k+4+j];
        }
        return result;
      }
      const ids=selected(grid,n,x,y,z);
      const expected=shade(all);
      assert.deepEqual(shade(ids),expected);
      samples++;if(expected[0]>0)lit++;
      fullTests+=n;maskedTests+=ids.length;
    }
  }
  assert.ok(maskedTests<fullTests&&lit>0);
  assert.ok(metrics.peakCandidates>48&&metrics.overflowEntries>0);
  t.diagnostic(JSON.stringify({samples,lit,fullTests,maskedTests,metrics}));
});

test('07.06 tilted moving cameras retain near-plane, behind-eye and edge-crossing sphere contributions',()=>{
  const w=321,h=181,n=257,grid=lightClusters(w,h),F=new Float32Array(32),data=new Float32Array(8*n);
  const rng1=rng(2269),points=[];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  for(const spin of [.19,2.3,-1.44]){
    const c=Math.cos(spin),s=Math.sin(spin),yaw=[s,0,c],side=[c,0,-s];
    const eye=[-84.5,12,33],tx=.76*w/h,ty=.76,jx=.4/w,jy=-.25/h;
    const right=side.map((v,i)=>v/tx+jx*yaw[i]),up=[s*jy,1/ty,c*jy];
    F.set([...right,-dot(eye,right),...up,-dot(eye,up)],0);
    F.set([...yaw,-dot(eye,yaw)],12);
    F[31]=.05;
    points.length=0;
    for(let i=0;i<n;i++){
      const x=i===0?0:i===1?w-1:Math.floor(rng1()*w),y=Math.floor(rng1()*h);
      const z=i%7===0?.051:1+rng1()*36;
      const u=(2*(x+.5)/w-1-jx)*tx,v=(1-2*(y+.5)/h-jy)*ty;
      const p=eye.map((e,k)=>e+z*(yaw[k]+u*side[k]+(k===1?v:0)));
      const radius=i%7===0?1:.2+rng1();
      // Every sphere contains its sample. Some centers cross the eye plane.
      const offset=i%7===0?yaw:side;
      const xyz=p.map((v,k)=>v-.98*radius*offset[k]);
      data.set([...xyz,radius,1,1,1,0],i*8);
      points.push([x,y,z]);
    }
    fillLightClusters(grid,F,data,{});
    for(const [i,point] of points.entries())assert.ok(selected(grid,n,...point).includes(i),'source '+i);
  }
});
