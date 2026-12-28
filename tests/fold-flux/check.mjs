import assert from 'node:assert/strict';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {readFileSync} from 'node:fs';
import {entry,source,probe,radii,rotations,roots} from './reference.mjs';

function build(budget){
  const c=compile(entry,{portable:true,verify:validate,readFile:p=>p===entry?source(budget):readFileSync(p,'utf8')});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&c.report.rayPlan.features.solarDifferentials&&c.report.rayPlan.features.solarCaustics);
  assert.equal(c.meta.cinema.raySunPaths,budget);
  const p=instantiate(c);
  p.init();
  const mod=new WebAssembly.Module(c.wasm);
  const mesh=['vertices','indices'].map(k=>{
    const data=WebAssembly.Module.customSections(mod,'world.'+k);
    assert.ok(data.length===1&&data[0].byteLength>0);
    return new Uint8Array(data[0]);
  });
  return {p,mesh};
}
const a=build(9),b=build(16),pair=[a.p,b.p];
assert.deepEqual(a.mesh,b.mesh);
for(const key of ['meshes','materials','batches','keys','state','nStatic','indexFormat'])
  assert.deepEqual(a.p.meta[key],b.p.meta[key],key);
assert.deepEqual({...a.p.meta.cinema,raySunPaths:16},b.p.meta.cinema);
const words=(p,k,n)=>{const {addr,words}=p.meta.layout[k];return p.i32.subarray(addr>>2,(addr>>2)+(n??words));};
const floats=(p,k,n)=>new Float32Array(words(p,k,n).buffer,p.meta.layout[k].addr,n);
function key(code){
  for(const p of pair){
    assert.ok(Object.hasOwn(p.meta.keys,code));
    p.key(code,1);p.key(code,0);
  }
}
const state=(p,k)=>p.state('caustic.'+k);
const close=(x,y,tol)=>assert.ok(Math.abs(x-y)<tol,[x,y,tol].join(' '));
const rows=[];
let frames=0,poses=0,minClearance=Infinity,worstSlope=0,minShare=1,minGap=1;
function view(width,angle,stop){
  for(const p of pair){p.tick();p.view(0,width,width*9/16);}
  for(const k of ['uniforms','frame','n_dyn','ray_colors','lights','cam','first','count','morph'])
    assert.deepEqual(words(a.p,k),words(b.p,k),k);
  assert.deepEqual(words(a.p,'insts',64),words(b.p,'insts',64));
  for(const k of ['angle','radius','phase','live','cut'])assert.equal(state(a.p,k),state(b.p,k));
  const p=a.p,radius=state(p,'radius');
  close(state(p,'angle'),angle*Math.PI/180,1e-7);
  assert.equal(state(p,'cut'),Math.fround([0,-1,.2,.8][stop]));
  assert.equal(words(p,'n_dyn')[0],stop?2:1);
  const u=floats(p,'uniforms',8);
  close(u[0],Math.cos(angle*Math.PI/180),1e-6);
  close(u[1],Math.sin(angle*Math.PI/180),1e-6);
  assert.equal(u[4],radius);
  const q=probe({width,radius,angle,stop});
  assert.deepEqual(q.rays.map(x=>x.blocked),[1,2,3].map(i=>i===stop));
  if(stop){
    const inst=floats(p,'insts',64);
    close(inst[50],5.5,1e-7);
    close(inst[56],.4*radius,1e-7);
    q.rays.forEach((r,i)=>{
      const gap=Math.abs((r.stop[0]-inst[48])*u[0]+(r.stop[1]-inst[49])*u[1])-inst[56]/2;
      minClearance=Math.min(minClearance,Math.abs(gap));
      assert.equal(gap<0,i+1===stop);
    });
  }
  frames++;
  return q;
}

// Independent physical replay. Start with the authored outgoing slope,
// derive the normal and solve Snell again from inside the glass.
function forward(u,a){
  const slope=(-3+a*a*(.16*a-1.32*u)/(u*u+.48*a*a))/4;
  const z=1/Math.hypot(1,slope);
  const tilt=Math.atan2(-.6-slope*z,Math.sqrt(1.5**2-.6**2)-z);
  const theta=Math.asin(-.6/1.5)-tilt;
  const beta=Math.asin(1.5*Math.sin(theta));
  const trans=(n,ci,ct)=>1-.5*(((ci-n*ct)/(ci+n*ct))**2+((n*ci-ct)/(n*ci+ct))**2);
  const pass=trans(1.5,.8,Math.sqrt(.84))*trans(1/1.5,Math.cos(theta),Math.cos(beta));
  return {hit:3+u+4*Math.tan(tilt+beta),irradiance:.45*.8*pass};
}
function verify(opt){
  const {rays,rgb,gap}=probe(opt);
  minGap=Math.min(minGap,gap);
  assert.deepEqual(rays.map(r=>Math.sign(r.jacobian)),[1,-1,1]);
  const sum=[0,0,0];
  for(const [i,r] of rays.entries()){
    const {radius:a}=opt,h=a*1e-5;
    if(opt.angle===-45)close(r.t,[-1,.2,.8][i],1e-12);
    close(forward(r.u,a).hit,r.localX,5e-15);
    const derivative=(forward(r.u+h,a).hit-forward(r.u-h,a).hit)/(2*h);
    worstSlope=Math.max(worstSlope,Math.abs(derivative-r.jacobian));
    close(r.flux*Math.abs(r.jacobian),forward(r.u,a).irradiance,1e-14);
    const blocked=probe({...opt,stop:i+1});
    assert.deepEqual(blocked.rays.filter(p=>p.blocked).map(p=>p.u),[r.u]);
    for(let j=0;j<3;j++){
      close(r.exit[j]+4*r.outgoing[j]/r.outgoing[2],r.receiver[j],1e-14);
      close(blocked.rgb[j]+r.rgb[j],rgb[j],1e-14);
      sum[j]+=blocked.rgb[j];
      minShare=Math.min(minShare,r.rgb[j]/rgb[j]);
    }
  }
  for(let j=0;j<3;j++){close(sum[j],2*rgb[j],1e-14);assert.ok(rgb[j]<1);}
  poses++;
}

for(const [turn,angle] of Object.entries(rotations))for(const [code,radius] of Object.entries(radii)){
  if(radius<.04&&turn!=='KeyQ')continue;
  key(turn);key(code);
  for(const width of [320,640,1920,3840]){
    verify({width,radius,angle});
    for(let stop=0;stop<4;stop++){
      key('Digit'+stop);view(width,angle,stop);
      assert.equal(state(a.p,'radius'),Math.fround(radius));
    }
  }
  const {x,y,rays,gap,rgb}=probe({angle,radius});
  rows.push({turn,code,x,y,gap,u:rays.map(p=>p.u),flux:rays.map(p=>p.flux),rgb});
}
key('KeyD');key('KeyN');key('Digit2');key('Space');
const radiiSeen=[];
for(let i=0;i<380;i++){
  view(320,30,2);
  const radius=state(a.p,'radius');
  close(radius,.04+.30*(1-Math.cos(state(a.p,'phase'))),2e-7);
  radiiSeen.push(radius);
  verify({width:320,radius,angle:30});
}
// At 60 Hz the nearest tick is within half a tick of each extremum.
const edgeError=.30*(1-Math.cos(1/120))+2e-7;
assert.ok(Math.min(...radiiSeen)<.04+edgeError&&Math.max(...radiiSeen)>.64-edgeError);
key('Space');view(320,30,2);
assert.equal(state(a.p,'radius'),radiiSeen.at(-1));
assert.ok(minClearance>.00079&&minGap>.00038&&minShare>.20&&worstSlope<1e-7);

// Integrate the actual flux on the receiver strip and compare with the
// Fresnel-weighted incident energy over all three preimages in the glass.
function integrate(f,l,r){
  const n=256,h=(r-l)/n;
  let sum=f(l)+f(r);
  for(let i=1;i<n;i++)sum+=(i%2?4:2)*f(l+i*h);
  return sum*h/3;
}
let fluxError=0;
for(const radius of Object.values(radii)){
  const b=.1,left=roots(-b),right=roots(b);
  const incident=left.reduce((sum,t,i)=>sum+Math.abs(integrate(u=>forward(u,radius).irradiance,t*radius,right[i]*radius)),0);
  const received=integrate(p=>{
    const t=roots(p/radius);
    return t.reduce((sum,u,i)=>sum+forward(u*radius,radius).irradiance*
      Math.abs((u*u+.48)/((u-t[(i+1)%3])*(u-t[(i+2)%3]))),0);
  },-b*radius,b*radius);
  fluxError=Math.max(fluxError,Math.abs(1-received/incident));
}
assert.ok(fluxError<1e-8);
console.log(JSON.stringify({frames,poses,minClearance,worstSlope,minShare,minGap,fluxError,rows},null,2));
