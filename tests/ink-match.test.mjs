import test from 'node:test';
import assert from 'node:assert/strict';
import {matchInk} from '../runtime/ink-match.js';

const points=rows=>Float32Array.from(rows.flatMap(([x,y,g=0,z=1])=>[x,y,z,g]));
const ids=n=>Array.from({length:n},(_,i)=>i);
const ordinal=(p,i)=>p[4*i+3];
const mapTo=(a,b,text,other,aspect=1)=>matchInk(a,b,{beforeText:text,afterText:other,aspect});
const cost=(a,b,map,aspect=1)=>map.reduce((d,t,i)=>
  d+((a[4*i]-b[4*t])*aspect)**2+(a[4*i+1]-b[4*t+1])**2,0);
const cloud=counts=>points(counts.flatMap((n,g)=>ids(n).map(j=>[(g+.5)/counts.length,(j+.5)/n,g,(1+j)/n])));
function permutation(m,n){
  assert.ok(m instanceof Uint32Array);
  assert.equal(m.length,n);
  const seen=new Uint8Array(n);
  for(const t of m){assert.ok(t<n&&!seen[t]);seen[t]=1;}
}

test('empty, singleton, invalid inputs, no mutation and stable coincident samples',()=>{
  const empty=new Float32Array(),one=points([[0,1]]),dup=points([[.5,.5],[.5,.5],[.5,.5]]);
  permutation(matchInk(empty,empty),0);
  assert.deepEqual([...matchInk(one,points([[1,1]]))],[0]);
  assert.throws(()=>matchInk([],empty),TypeError);
  assert.throws(()=>matchInk(one,empty),RangeError);
  assert.throws(()=>matchInk(one.subarray(1),one.subarray(1)),RangeError);
  for(const aspect of [0,-1,NaN,Infinity])assert.throws(()=>matchInk(one,one,{aspect}),RangeError);
  assert.throws(()=>matchInk(one,points([[NaN,.5]])),RangeError);
  const saved=dup.slice(),to=points([[.5,.5,1,.3],[.5,.5,1,.1],[.5,.5,1,.9]]);
  const target=to.slice();
  assert.deepEqual([...mapTo(dup,to,'木','水木')],[0,1,2]);
  assert.deepEqual(dup,saved);assert.deepEqual(to,target);
});

test('translations, positive axis scaling and permutations preserve corresponding points',()=>{
  const grid=ids(35).map(i=>[(i%7)/8,Math.floor(i/7)/8,Math.floor(i/14)]);
  const a=points(grid),moved=grid.map(([x,y,g])=>[.125+.5*x,.25+.25*y,g]);
  for(const aspect of [.1,1,3]){
    assert.deepEqual([...mapTo(a,points(moved),'文字云','文字云',aspect)],ids(35));
    const shuffled=ids(35).map(i=>i*13%35);
    const paired=mapTo(a,points(shuffled.map(i=>moved[i])),'文字云','文字云',aspect);
    assert.deepEqual([...paired].map(i=>shuffled[i]),ids(35));
  }
});

test('same digits survive middle replacements, reordered characters follow identity',()=>{
  const a=cloud([4,4,4,4]),b=cloud([4,4,4,4]);
  assert.deepEqual([...mapTo(a,b,'1009','1109')],ids(16));
  const swap=mapTo(a,b,'ABCD','DCBA');
  for(let i=0;i<16;i++)assert.equal(ordinal(b,swap[i]),3-ordinal(a,i));
  // Repeated graphemes have unequal ink budgets. Both old occurrences
  // still get a corresponding copy before sending surplus to other copies.
  const old=cloud([4,1,1]),next=cloud([1,1,4]);
  const map=mapTo(old,next,'甲甲乙','甲乙甲');
  permutation(map,6);
  assert.equal(ordinal(next,map[4]),2);
  assert.equal(ordinal(next,map[5]),1);
  assert.equal([...map.subarray(0,4)].filter(t=>ordinal(next,t)===0).length,1);
});

test('insertion and deletion preserve Chinese, NFC equivalents and ZWJ grapheme ordinals including spaces',()=>{
  const first='上é 海👩🏽‍💻',second='上新e\u0301 海👩🏽‍💻';
  const a=cloud([2,2,0,2,3]),b=cloud([2,1,2,0,2,2]);
  for(const [x,y,from,to,links] of [[a,b,first,second,[[0,0],[1,2],[3,4],[4,5]]],
                                  [b,a,second,first,[[0,0],[2,1],[4,3],[5,4]]]]){
    const m=mapTo(x,y,from,to);
    permutation(m,9);
    for(const [u,v] of links){
      const n=[...m].filter((t,i)=>ordinal(x,i)===u&&ordinal(y,t)===v).length;
      assert.equal(n,2);
    }
  }
});

test('aspect weights actual movement, and missing metadata falls back to geometry',()=>{
  const a=points([[0,0],[1,1]]),b=points([[0,1],[1,0]]);
  assert.deepEqual([...matchInk(a,b,{aspect:2})],[0,1]);
  assert.deepEqual([...matchInk(a,b,{aspect:.5})],[1,0]);
  assert.deepEqual([...mapTo(points([[0,0,8],[1,1,.5]]),b,'文','数',.5)],[1,0]);
});

function permutations(a){
  return a.length?a.flatMap(i=>permutations(a.filter(v=>v!==i)).map(p=>[i,...p])):[[]];
}
test('independent exhaustive search confirms maximum same-grapheme count with unequal point budgets',()=>{
  const choices=permutations(ids(6));
  for(const [s,t] of [['101','110'],['甲甲乙','乙甲乙'],['ABA','AAA'],['001','999']]){
    for(const counts of [[1,3,2],[2,1,3],[0,2,4],[6,0,0]]){
      const a=cloud(counts),b=cloud([2,1,3]);
      const score=m=>m.reduce((v,k,i)=>v+Number(s[ordinal(a,i)]===t[ordinal(b,k)]),0);
      const m=mapTo(a,b,s,t);permutation(m,6);
      assert.equal(score(m),Math.max(...choices.map(score)));
    }
  }
});

test('local geometric assignment is deterministic but has a known nonoptimal configuration',()=>{
  const a=points([[3,10],[8,13],[0,9],[1,4]].map(p=>p.map(x=>x/16)));
  const b=points([[8,12],[9,7],[8,11],[14,6]].map(p=>p.map(x=>x/16)));
  const optimal=Math.min(...permutations(ids(4)).map(m=>cost(a,b,m)));
  const m=matchInk(a,b);
  assert.equal(optimal,.99609375);
  assert.ok(cost(a,b,m)>=optimal&&cost(a,b,m)<=1.11328125);
  assert.deepEqual(matchInk(a,b),m);
});

test('dense changes reduce travel against index pairing and retain every target through an interruption',t=>{
  const n=4096,rows=ids(n).map(i=>[(i%64+.25)/64,((i>>6)+.25)/64,0]);
  const a=points(rows),b=points(ids(n).map(i=>{
    const [x,y]=rows[(i*1597+133)%n];
    return [x+.003*Math.sin(i),y+.003*Math.cos(i),0];
  }));
  const m=mapTo(a,b,'8','3',2);
  permutation(m,n);
  const indexed=cost(a,b,ids(n),2),paired=cost(a,b,m,2);
  assert.ok(paired<indexed*.01);
  t.diagnostic(JSON.stringify({n,indexed,paired}));
  const current=points([...m].map((k,i)=>[0,1].map(d=>a[4*i+d]*.7+b[4*k+d]*.3).concat(ordinal(b,k))));
  const c=cloud([1,n-1]),next=mapTo(current,c,'3','38',2);
  permutation(next,n);
  assert.deepEqual(mapTo(current,c,'3','38',2),next);
});

test('skewed recurring glyphs can force all three passes on the same update',t=>{
  const n=4096;
  const a=cloud([n-6,2,2,2]),b=cloud([2,4,2,n-8]);
  const start=performance.now(),m=mapTo(a,b,'AABB','AABB'),ms=performance.now()-start;
  permutation(m,n);
  let same=0,copy=0;
  for(let i=0;i<n;i++){
    const from=ordinal(a,i),to=ordinal(b,m[i]);
    if(from===to)copy++;
    if((from<2)===(to<2))same++;
  }
  assert.deepEqual([copy,same],[8,10]);
  t.diagnostic(JSON.stringify({n,copy,same,residual:n-same,ms}));
});
