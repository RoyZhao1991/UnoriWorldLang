// CPU-only differential tests. The reference retains its inverse index;
// the streaming path can reuse scratch arrays after the visitor returns.
import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {compileMap,streamTiles} from '../src/equation-isolation.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {ROOT,VIEW,mem,src} from './util.mjs';

function model(body,params=[]){
  return equationModel(mem,'f',params,src(body+VIEW).readFile);
}
const square=[-1,1,-1,1];

function compare(m,domain,partition){
  const {nx,ny}=partition,slow=m.imageSlow??m.image;
  const retained=compileMap({domain,image:slow},partition);
  const rows=[];
  retained.visitTiles((...row)=>rows.push(structuredClone(row)));
  assert.equal(rows.length,nx*ny);
  let k=0;
  function image(b){
    assert.ok(domain[0]<=b[0]&&b[0]<=b[1]&&b[1]<=domain[1]);
    assert.ok(domain[2]<=b[2]&&b[2]<=b[3]&&b[3]<=domain[3]);
    const actual=m.image(b);
    // Compare all four Jacobian enclosures too. A narrower final view
    // can hide errors in an intermediate derivative or orientation test.
    if(m.imageSlow)assert.deepEqual(actual,slow(b),'interval enclosure at tile '+k);
    return actual;
  }
  const {stats}=streamTiles({domain,image},partition,(T,view,orientation,C,inner,center)=>{
    assert.deepEqual([T,view,orientation,C,inner,center],rows[k],'tile '+k);
    const [x,X,y,Y]=T,i=k%nx,j=Math.floor(k/nx);
    assert.equal(x,i===0?domain[0]:rows[k-1][0][1]);
    assert.equal(y,j===0?domain[2]:rows[k-nx][0][3]);
    if(i===nx-1)assert.equal(X,domain[1]);
    if(j===ny-1)assert.equal(Y,domain[3]);
    assert.ok(x<X&&y<Y);
    const u=(x+X)*.5,v=(y+Y)*.5;
    assert.deepEqual(center,slow([u,u,v,v]));
    // Cross-check the bounds against point evaluation too: the two
    // constructors may share enclosure code, including the owner halo.
    for(const [a,b] of [[x,y],[X,y],[x,Y],[X,Y],[u,v]]){
      const [p,q,xx,xy,yx,yy]=m.eval(a,b);
      assert.ok(view[0]<=p&&p<=view[1]&&view[2]<=q&&q<=view[3]);
      if(orientation)assert.equal(Math.sign(xx*yy-xy*yx),orientation);
    }
    k++;
  });
  assert.equal(k,rows.length);
  for(const name of ['boxes','points','regular','nx','ny'])assert.equal(stats[name],retained.stats[name],name);
  assert.equal(stats.boxes,k);
  assert.equal(stats.points,k);
  return rows;
}

test('streamed tile order, image enclosures and inverse remainders match across folds',()=>{
  const fold=model('@equation fn f(p:vec2)->vec2{return vec2(p.x*p.x,p.y)}');
  const rows=compare(fold,[-2.5,2.5,-.75,2.125],{nx:5,ny:3,bins:8});
  assert.deepEqual(rows.slice(0,5).map(r=>r[2]),[-1,-1,0,1,1]);
  assert.ok(!rows[2][3]&&!rows[2][4]); // no inverse for the singular centre
  const nonlinear=model(`@equation fn f(p:vec2,a:vec2)->vec2{
    let t=p*p
    return t+a*t.yx+p.yx
  }`,[[.375,-.125]]);
  for(const overlap of [0,.22,1])compare(nonlinear,square,{nx:9,ny:7,bins:9,overlap});
});

test('clipped halos, thin domains and one-dimensional partitions preserve boundary owners',()=>{
  const f=model(`@equation fn f(p:vec2)->vec2{
    return vec2(sqrt(p.x-1.0),p.y/(p.x-1.0))
  }`);
  // Overlap extending beyond the left boundary would make both functions undefined.
  compare(f,[1.00001,2,-.5,.5],{nx:7,ny:1,overlap:1});
  const flip=model('@equation fn f(p:vec2)->vec2{return p.yx}');
  for(const nx of [1,8])compare(flip,[.25,.25+2**-43,-.1,.3],{nx,ny:7,overlap:0,bins:3});
});

test('generated interval evaluation agrees on trigonometry, vectors and the optical chart',()=>{
  const f=model(`@equation fn f(p:vec2,w:vec3)->vec2{
    let a=vec3(p,1.0)
    let v=normalize(cross(a,w))
    return vec2(dot(v,a)+cos(p.y),sin(p.x)/length(a))
  }`,[[1,.3,0]]);
  compare(f,[-4.2,4.7,-3.2,3.8],{nx:13,ny:8,bins:13});
  // Cross the argument-reduction fallback at |x|=128.
  compare(f,[-131,-125,126,130],{nx:7,ny:5,bins:4});
  const coupled=model(`@equation fn f(p:vec2)->vec2{
    let t=-p.x*p.y
    return vec2(sin(t)+cos(t),p.y/(t-10.0))
  }`);
  compare(coupled,[-3,2,-1,1],{nx:9,ny:3,bins:5});
  const refract=equationModel(join(ROOT,'tests/equation/search.wl'),'law.refract',[[0,0],[-.6,0],.75]);
  compare(refract,[-1.92,.72,-.29,.28],{nx:17,ny:9,bins:16,overlap:0});
});

test('reject invalid grids and domains before the first evaluation or callback',()=>{
  const stop=()=>assert.fail('invalid partition reached the evaluator or visitor');
  const base={nx:1,ny:1};
  const bad=[{nx:0},{ny:.5},{bins:0},{bins:1025},{nx:1025},{nx:513,ny:512},
    {overlap:-.01},{overlap:1.01},{overlap:NaN}];
  for(const domain of [[-1,1,1,1],[0,-1,0,1],[0,NaN,0,1],[0,1,0,Infinity],[0,1,2],null,square]){
    for(const patch of domain===square?bad:[{}]){
      const input={domain,image:stop},partition={...base,...patch};
      assert.throws(()=>compileMap(input,partition),RangeError);
      assert.throws(()=>streamTiles(input,partition,stop),RangeError);
    }
  }
});

test('streaming propagates arithmetic and visitor failures without reading later tiles',()=>{
  const invalid=[['vec2(1.0)/p',square],['sqrt(p)',square],['p*p',[1e200,2e200,0,1]]];
  for(const [body,domain] of invalid){
    const m=model('@equation fn f(p:vec2)->vec2{return '+body+'}');
    const grid={nx:1,ny:1};
    assert.throws(()=>compileMap({domain,image:m.imageSlow??m.image},grid),RangeError);
    assert.throws(()=>streamTiles({domain,image:m.image},grid,()=>assert.fail('invalid tile emitted')),RangeError);
  }
  const m=model('@equation fn f(p:vec2)->vec2{return p}');
  let calls=0,visits=0;
  const input={domain:square,image:b=>{calls++;return m.image(b);}};
  const stop=new Error('stop after first tile');
  assert.throws(()=>streamTiles(input,{nx:5,ny:7},()=>{visits++;throw stop;}),e=>e===stop);
  assert.equal(visits,1);
  assert.equal(calls,2);
});
