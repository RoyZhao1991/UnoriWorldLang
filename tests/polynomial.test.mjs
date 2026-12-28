// node --test tests/polynomial.test.mjs
// The coefficients are inputs to a pure WL call. No JS root callback.
import assert from 'node:assert/strict';
import test from 'node:test';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {build,rng} from './util.mjs';

const OK=0,REPEATED=1,ALL=2,UNRESOLVED=3;
const source=build(`
use poly from "std/polynomial"
input coefficients:vec4=vec4(0.0)
input special:i32=0
output points:vec3=vec3(0.0)
output count:i32=0
output status:i32=0
on tick(_dt){
  var c=coefficients
  if special!=0{c.x=from_bits(special)}
  let result=poly.real(c)
  points=result.points
  count=result.count
  status=result.status
}
sky(d,_l){return poly.real(vec4(d,1.0)).points}
`,{portable:true,release:true});
function open(){
  const p=instantiate(source);
  p.init();
  const {api}=ports(p);
  return (coefficients,special=0)=>{
    api.write({coefficients,special});
    p.tick();
    const {points,count,status}=api.read();
    assert.ok(count>=0&&count<=3&&points.every(Number.isFinite));
    assert.ok(points.slice(count).every(x=>x===0));
    for(let i=1;i<count;i++)assert.ok(points[i-1]<points[i]);
    return {roots:points.slice(0,count),status};
  };
}
function compare(solve,c,expected,status=OK,tol=2e-6){
  const result=solve(c),{roots}=result;
  const note=()=>JSON.stringify({c,result,expected,status});
  assert.ok(result.status===status&&roots.length===expected.length,note());
  let worst=0;
  for(let i=0;i<roots.length;i++){
    const error=Math.abs(roots[i]-expected[i]);
    assert.ok(error<=tol*Math.abs(expected[i]),note());
    worst=Math.max(worst,error);
  }
  return worst;
}

test('all multisets of three integer roots from -10 through 10',t=>{
  const solve=open();
  assert.deepEqual(source.diags.list,[]);
  assert.ok(source.meta.sky);
  let count=0,peak=0;
  for(let i=-10;i<=10;i++)for(let j=i;j<=10;j++)for(let k=j;k<=10;k++){
    const roots=[...new Set([i,j,k])];
    const c=[-i*j*k,i*j+j*k+k*i,-(i+j+k),1];
    const s=(count%2?-1:1)*2**([-80,0,80][count%3]);
    peak=Math.max(peak,compare(solve,c.map(a=>a*s),roots,roots.length===3?OK:REPEATED));
    count++;
  }
  assert.equal(count,1771);
  assert.ok(peak<2e-6);
  t.diagnostic(JSON.stringify({count,peak}));
});

test('one real root survives reversal and a conjugate pair',()=>{
  const solve=open();
  for(let i=-16;i<=16;i++)for(const b of [-3,0,3])for(const v of [.5,1,2]){
    // (x-r)((x-b)^2+v^2) has only r on the real line.
    const r=i/2,k=b*b+v*v;
    compare(solve,[-r*k,k+2*r*b,-2*b-r,1],[r]);
  }
  for(const n of [-120,-90,-3,0,3,90,120]){
    compare(solve,[-(2**n),0,0,1],[2**(n/3)]);
    compare(solve,[1,0,0,2**n],[-(2**(-n/3))]);
  }
  compare(solve,[-2,0,0,1],[Math.cbrt(2)]);
});

test('the two stationary values retain ordered branches and endpoint multiplicities',()=>{
  const solve=open();
  for(const t of [2**-40,2**-24,.125,.25,.5,.75,.875]){
    const angle=Math.acos(1-2*t)/3;
    const expected=[1,-1,0].map(k=>.5+Math.cos(angle+2*k*Math.PI/3));
    compare(solve,[-t,0,3,-2],expected);
  }
  compare(solve,[0,0,3,-2],[0,1.5],REPEATED);
  compare(solve,[-1,0,3,-2],[-.5,1],REPEATED);
  compare(solve,[2,-11,12,9],[-2,1/3],REPEATED);
  compare(solve,[-1000000,30000,-300,1],[100],REPEATED);
  compare(solve,[2,-3,0,1],[-2,1],REPEATED);
  // An adjacent binary32 coefficient changes the mathematical count.
  // An uncertain sign must not be accepted as a repeated root.
  for(const d of [2+2**-22,2-2**-22])compare(solve,[d,-3,0,1],[],UNRESOLVED);
});

test('degree reduction, cancellation in the quadratic formula and constants',()=>{
  const solve=open();
  compare(solve,[1,1e10,1,0],[-1e10,-1e-10]);
  compare(solve,[1-2**-24,-2,1,0],[1-2**-12,1+2**-12]);
  compare(solve,[1+2**-23,-2,1,0],[]);
  compare(solve,[1,-2,1,0],[1],REPEATED);
  compare(solve,[0,-2,1,0],[0,2]);
  compare(solve,[0,0,1,0],[0],REPEATED);
  compare(solve,[5,2,0,0],[-2.5]);
  compare(solve,[-1,0,0,0],[]);
  compare(solve,[0,0,0,0],[],ALL);
});

test('unusable numeric inputs do not silently lower the degree',()=>{
  const solve=open();
  for(const special of [0x7f800000,0x7fc00000,1]){
    assert.deepEqual(solve([0,1,0,1],special),{roots:[],status:UNRESOLVED});
  }
  compare(solve,[1,0,0,2**-149],[],UNRESOLVED);
  compare(solve,[2**-126,0,0,2**127],[],UNRESOLVED);
});

test('mixed scales agree with the integer discriminant and a binary64 residual',t=>{
  const solve=open(),roll=rng(38122);
  let peak=0,one=0,three=0;
  for(let i=0;i<4200;i++){
    // The input generator produces integer multiples of 2^-54.
    // A common power-of-two factor leaves the discriminant sign intact.
    const p=Array.from({length:4},()=>Math.fround((roll()-.5)*2**(Math.floor(roll()*45)-22)));
    const [d,c,b,a]=p.map(x=>BigInt(x*2**54));
    const disc=18n*a*b*c*d-4n*b**3n*d+b*b*c*c-4n*a*c**3n-27n*a*a*d*d;
    assert.ok(a!==0n&&disc!==0n);
    const {roots,status}=solve(p);
    assert.ok(status===OK&&roots.length===(disc>0n?3:1),JSON.stringify({p,roots,status}));
    if(roots.length===1)one++;else three++;
    for(const x of roots){
      const terms=[p[0],p[1]*x,p[2]*x*x,p[3]*x*x*x];
      const error=Math.abs(terms.reduce((a,b)=>a+b,0))/terms.reduce((s,v)=>s+Math.abs(v),0);
      assert.ok(error<6e-7,JSON.stringify({p,x,error}));
      peak=Math.max(peak,error);
    }
  }
  t.diagnostic(JSON.stringify({one,three,peak}));
});
