import test from 'node:test';
import assert from 'node:assert/strict';
import {fitInk} from '../runtime/fit-ink.js';

test('centers the largest rectangle, allows touching and breaks exact ties consistently',()=>{
  assert.deepEqual(fitInk([7,-2,12,6],[],1),[10,-2,6,6]);
  assert.deepEqual(fitInk([7,-2,12,6],[],3),[7,-1,12,4]);
  assert.deepEqual(fitInk([0,0,10,10],[[0,0,1,10],[7,0,3,10]],1),[1,2,6,6]);
  assert.deepEqual(fitInk([0,0,10,10],[[4,0,2,10]],1),[0,3,4,4]);
  assert.deepEqual(fitInk([0,0,10,10],[[0,4,10,2]],1),[3,0,4,4]);
  assert.deepEqual(fitInk([0,0,10,10],[[3,0,2,10],[8,0,2,10]],1),[5,3.5,3,3]);
  assert.deepEqual(fitInk([0,0,10,10],[[-2,0,2,6],[10,1,2,2],[0,10,1,1]],1),[0,0,10,10]);
  assert.equal(fitInk([0,0,10,10],[[-1,-1,13,13]],1),null);
  assert.equal(fitInk([0,0,10,10],[[0,0,10,6],[0,4,10,7]],1),null);
});

test('rejects malformed geometry and non-finite inputs even outside the bounds',()=>{
  const box=[0,0,6,5];
  for(const ratio of [0,-1,Infinity,-Infinity,NaN,'1',undefined,null])
    assert.equal(fitInk(box,[],ratio),null);
  for(const bad of [null,undefined,{},[],[0,0,1],[0,0,1,1,2],[0,1,0,2],[9,1,2,-1],
      [NaN,0,1,1],[0,-Infinity,1,1],[0,0,'1',3],[0,0,1,Infinity],[1e308,0,1e308,2],[1e308,0,1,1]]){
    assert.equal(fitInk(bad,[],1),null);
    assert.equal(fitInk(box,[bad],1),null);
  }
  assert.equal(fitInk(box,null,1),null);
  assert.equal(fitInk(box,[box,[0,0,1,NaN]],1),null);
});

test('fractional origin, overlap, duplicates and clipping preserve the exact open boundaries',()=>{
  const box=Object.freeze([-0.5,1.25,9,5]);
  const blocks=Object.freeze([[-1,-1,3.5,15],[8,3.25,1,8],[7.5,1.25,2,4],
    [7.5,1.25,2,4],[7.5,4.5,1,3]].map(Object.freeze));
  assert.deepEqual(fitInk(box,blocks,1),[2.5,1.25,5,5]);
  const narrow=fitInk([0,0,1,1],[[0,0,0.5,1],[0.5+2**-40,0,0.25,1],[0.75,0,0.25,1]],1);
  assert.deepEqual(narrow,[0.5,(1-2**-40)/2,2**-40,2**-40]);
  for(const [l,r] of [[.1,.3],[-.9,-.1],[-.7,.2]]){
    const [x,y,w,h]=fitInk([-1,-1,2,2],[[-2,-1,l+2,2],[r,-1,2,2]],1);
    assert.ok(x>=-2+(l+2)&&x+w<=r&&y>=-1&&y+h<=1);
    assert.ok(Math.abs(w-(r-l))<1e-14&&w===h);
  }
});

// Independent exhaustive oracle for integer inputs and rational p/q.
// Scale x by 2q and y by 2p. An optimal box is limited in at least one
// dimension by integral edges, so its scaled size is an even integer.
// Its closest possible center (including halfway positions) is integral.
function brute([x,y,w,h],blocks,p,q){
  const W=2*q*w,H=2*p*h;
  const masks=blocks.map(([a,b,c,d])=>[2*q*(a-x),2*p*(b-y),2*q*(a+c-x),2*p*(b+d-y)]);
  for(let k=Math.min(W,H);k>0;k-=2){
    let result=null,best=Infinity;
    for(let u=0;u+k<=W;u++)for(let v=0;v+k<=H;v++){
      if(masks.some(([l,t,r,b])=>l<u+k&&u<r&&t<v+k&&v<b))continue;
      const d=((2*u+k-W)*p)**2+((2*v+k-H)*q)**2;
      if(d>=best)continue;
      best=d;
      result=[x+u/(2*q),y+v/(2*p),k/(2*q),k/(2*p)];
    }
    if(result)return result;
  }
  return null;
}
function check(box,blocks,p,q){
  const actual=fitInk(box,blocks,p/q),expected=brute(box,blocks,p,q);
  const why=()=>JSON.stringify({box,blocks,p,q,actual,expected});
  if(!expected)assert.equal(actual,null,why());
  else if(!actual||actual.some((v,i)=>!Number.isFinite(v)||Math.abs(v-expected[i])>1e-11))
    assert.fail(why());
  assert.deepEqual(fitInk(box,blocks.slice().reverse(),p/q),actual);
}

test('every 3×3 obstruction mask agrees with an exhaustive placement search',()=>{
  for(let mask=0;mask<512;mask++){
    const blocks=[];
    for(let i=0;i<9;i++)if(mask&(1<<i))blocks.push([i%3,Math.floor(i/3),1,1]);
    for(const [p,q] of [[1,1],[2,1],[1,2],[3,2],[2,3]])check([0,0,3,3],blocks,p,q);
  }
});

test('offset, overlapping and partly outside rectangles agree with the independent oracle',()=>{
  let seed=23;
  const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
  for(let k=0;k<350;k++){
    const box=[next(9)-4,next(9)-4,1+next(8),1+next(8)];
    const blocks=Array.from({length:next(8)},()=>[box[0]+next(box[2]+4)-2,box[1]+next(box[3]+4)-2,1+next(6),1+next(6)]);
    check(box,blocks,1+next(5),1+next(5));
  }
});
