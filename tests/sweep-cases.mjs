import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,rng} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

const source=readFileSync(new URL('sweep.wl',import.meta.url),'utf8');
const axes=[0,1,2],zero=[0,0,0],unit=[1,1,1];
const f=Math.fround;
const data=new DataView(new ArrayBuffer(4));
function bits(x){data.setFloat32(0,x);return data.getUint32(0);}
function float(x){data.setUint32(0,x);return data.getFloat32(0);}
// Every finite binary32 number is an integer multiple of 2^-149.
// A double holds the exact power-of-two rescaling even at both extremes.
const span=2**149,Q=BigInt(span),integer=x=>BigInt(x*span);
const sign=(a,b)=>a>b?1:a<b?-1:0;
const cmp=([a,b],[x,y])=>sign(a*y,x*b);

// Independent event enumeration: intersect every face trajectory with both
// faces of the other box, including like-facing planes. Reconstruct all
// twelve plane positions at each exact rational event. The feasible set of
// an affine motion through a convex region is an interval, so testing its
// endpoints and all events suffices. No rounded slabs or velocity inverses.
function oracle(row){
  const [al,ah,da,bl,bh,db]=row.map(v=>v.map(integer));
  const events=[[0n,1n],[1n,1n]];
  for(const k of axes)for(const a of [al,ah])for(const b of [bl,bh]){
    let n=b[k]-a[k],d=da[k]-db[k];
    if(d<0n){n=-n;d=-d;}
    if(d&&n>=0n&&n<=d)events.push([n,d]);
  }
  let initial=0;
  const valid=[];
  for(const point of events.sort(cmp)){
    const [n,d]=point;
    const shift=(p,v)=>p.map((x,k)=>x*d+v[k]*n);
    const l=shift(al,da),h=shift(ah,da),p=shift(bl,db),q=shift(bh,db);
    if(axes.some(k=>h[k]<p[k]||l[k]>q[k]))continue;
    const normal=axes.map(k=>h[k]===p[k]?1:l[k]===q[k]?-1:0);
    if(!n){
      const count=normal.filter(Boolean).length;
      const has=axes.every(k=>l[k]<=p[k]&&h[k]>=q[k]);
      const inside=axes.every(k=>l[k]>=p[k]&&h[k]<=q[k]);
      initial=count?4-count:has?(inside?7:5):inside?6:4;
    }
    valid.push({point,normal});
  }
  if(!valid.length)return {flags:[0,0,0,0],entryAxes:zero,exitAxes:zero};
  const a=valid[0],b=valid.at(-1);
  return {flags:[0,1,initial,+(cmp(a.point,b.point)===0)],
    entryAxes:a.normal,exitAxes:b.normal,first:a.point,last:b.point};
}
function run(opt){
  const c=build(source,{portable:true,verify:validate,opt});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.equal(c.proof.ok,true);
  assert.match(c.meta.compute.jobs[0].code,/@compute/);
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  const input=w.meta.ports.filter(p=>p.mode==='input');
  const base=input.map(p=>w.meta.state[p.key].addr>>2);
  return row=>{
    // Inject nonfinite test values directly. Host input ports normally
    // reject these before author code gets to inspect them.
    if(row.some(v=>v.some(x=>!Number.isFinite(x)))){
      row.forEach((v,i)=>w.f32.set(v,base[i]));
    }else api.write(Object.fromEntries(input.map((p,i)=>[p.name,row[i]])));
    w.tick();return api.read();
  };
}
function bracket(values,[n,d],context){
  const [lo,hi]=values;
  assert.ok(0<=lo&&lo<=hi&&hi<=1,context);
  const l=integer(lo)*d,r=integer(hi)*d,t=n*Q;
  if(lo===hi)assert.equal(l,t,context);
  else{
    assert.equal(bits(hi),bits(lo)+1,context);
    assert.ok(l<t&&t<r,context);
  }
}
function compare(result,r,tag){
  const ctx=tag+' '+JSON.stringify(result);
  assert.deepEqual(result.flags,r.flags,ctx);
  assert.deepEqual(result.entryAxes,r.entryAxes,ctx);
  assert.deepEqual(result.exitAxes,r.exitAxes,ctx);
  if(!r.first){assert.deepEqual(result.times,[0,0,0,0],ctx);return;}
  bracket(result.times.slice(0,2),r.first,ctx);
  bracket(result.times.slice(2),r.last,ctx);
}
const swap=([al,ah,a,bl,bh,b])=>[bl,bh,b,al,ah,a];
const permute=row=>row.map(([x,y,z])=>[y,z,x]);
const box=(l=zero,h=unit,d=zero)=>[l,h,d];
const pair=(a,b)=>[...a,...b];
function* cases(){
  const half=2**-90;
  for(const dx of [half,0,-half]){
    // The relative speed rounds to 2 in both float and double.
    const r=pair(box(zero,unit,[2,2,0]),box([2,0,0],[3,1,1],[dx,0,0]));
    assert.equal(2-dx,2);
    assert.deepEqual(oracle(r).flags,[0,+(dx<=0),0,+(dx===0)]);
    yield ['sub-ulp grazing '+dx,r];
  }
  yield ['triple corner',pair(box(zero,unit,[4,4,4]),box([2,2,2],[3,3,3]))];
  yield ['moving thin barrier',pair(box([0,0,0],[.25,1,1],[512,0,0]),box([128,0,0],[128+2**-16,1,1],[-16,0,0]))];
  yield ['thin overlap but centre ray misses',pair(box(zero,unit,[20,0,0]),box([5,.99,0],[5.01,2,1]))];
  yield ['closed final instant',pair(box(zero,unit,[1,0,0]),box([2,0,0],[4,1,1]))];
  yield ['depart at zero',pair(box(zero,unit,[-1,0,0]),box([1,0,0],[2,1,1]))];
  yield ['slide on rail',pair(box(zero,unit,[5,0,0]),box([2,1,1],[3,2,2],[-2,0,0]))];
  yield ['equal displacement',pair(box(zero,unit,[4,-2,3]),box([1,0,0],[2,1,1],[4,-2,3]))];
  yield ['point',pair(box(),box(unit,[2,2,2]))];
  yield ['edge',pair(box(),box([1,1,0],[2,2,1]))];
  yield ['apart',pair(box(),box([2,0,0],[3,2,2]))];
  yield ['coincident',pair(box(),box())];
  yield ['contains',pair(box([-1,-2,-3],[2,2,2]),box())];
  yield ['overlap',pair(box(),box([.5,0,0],[2,1,1]))];
  yield ['opposite signed zero',pair(box([-0,-0,-0]),box([1,-0,0],[2,1,1],[-0,0,0]))];
  const max=float(0x7f7fffff),adj=float(0x7f7ffffe),low=float(0x800000),next=float(0x800001);
  yield ['full range by axis',pair(box([-max,low,0],[max,next,1],[max,low,0]),box([adj,next,0],[max,2*low,2],[-max,0,0]))];
  yield ['gradual underflow avoided',pair(box([low,0,0],[next,1,1],[low,0,0]),box([float(0x800002),0,0],[2*low,1,1]))];
  yield ['span 96',pair(box([0,0,0],[2**-36,1,1],[2**60,0,0]),box([2**-35,0,0],[1,1,1]))];
  yield ['rational tie different inputs',pair(box(zero,unit,[4,7,10]),box([2,3,4],[3,5,7],[1,1,1]))];
}
function* randomCases(){
  const random=rng(0x74f39);
  const int=(a,b)=>a+Math.floor(random()*(b+1-a));
  for(let i=0;i<2048;i++){
    // Ordinary data, quantized axes, and large per-axis changes of units.
    const powers=axes.map(()=>2**int(-110,110));
    const value=()=>i%2?int(-4,4):(random()-.5)*6;
    const body=()=>{
      const lo=axes.map(()=>value());
      const hi=lo.map(x=>x+(i%2?int(1,5):.05+random()*4));
      const d=axes.map(()=>int(0,5)?value()*4:0);
      return box(lo,hi,d).map(v=>v.map((x,k)=>f(x*powers[k])));
    };
    yield ['free '+i,pair(body(),body())];
  }
  for(let i=0;i<1024;i++){
    // Both moving, independently perturbed time ratios. Tiny tails can
    // decide either side of a near-corner despite identical float times.
    const a=int(1,9),b=int(1,9);
    const tiny=()=>f((random()<.5?-1:1)*(1+random())*2**int(-88,-19));
    yield ['near '+i,pair(box([tiny(),tiny(),0],[1,b,1],[2*a,2*b,0]),
      box([a+1,-1,0],[a+3,b,1],[tiny(),tiny(),0]))];
  }
  for(let i=0;i<512;i++){
    // Signed mantissas, arbitrary exponent alignment and cancellation.
    const term=()=>f((random()<.5?-1:1)*(1+random())*2**int(-40,52));
    const body=()=>{
      const a=axes.map(term),b=axes.map(term);
      return box(a.map((x,k)=>Math.min(x,b[k])),a.map((x,k)=>Math.max(x,b[k])),axes.map(term));
    };
    yield ['wide '+i,pair(body(),body())];
  }
}

export {source,oracle,run,bracket,compare};
export function* regular(){
  for(const [name,raw] of [...cases(),...randomCases()]){
    const row=raw.map(v=>v.map(f));
    for(const [id,input] of [row,swap(row),permute(row)].entries()){
      yield {name:name+' #'+id,input,category:'regular',expected:oracle(input)};
    }
  }
}
export function* exceptions(){
  for(const [bad,status,category] of [
    [box([0,1,0]),7,'shape'],[box([0,2,0]),7,'shape'],[box([NaN,0,0]),7,'nonfinite'],
    [box(zero,[1,Infinity,1]),7,'nonfinite'],[box(zero,unit,[0,-Infinity,0]),7,'nonfinite'],
    [box([0,0,2**-149]),13,'subnormal'],[box(zero,unit,[2**-130,0,0]),13,'subnormal'],
    [box(zero,unit,[2**-97,0,0]),13,'range'],[box([0,0,2**-98]),13,'range'],
    [box([9,0,2**-98],[10,1,1]),13,'range']
  ])for(const input of [pair(bad,box()),pair(box(),bad),permute(pair(bad,box()))]){
    yield {name:category,input,category,expected:{flags:[status,0,-1,0],entryAxes:zero,exitAxes:zero}};
  }
}
