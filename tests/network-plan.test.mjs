import test from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/network-plan.mjs';

const graph=(unknown,fixed,links,sources=[])=>({
  nodes:[...unknown,...fixed].map(name=>({name,fixed:fixed.includes(name)})),
  links:links.map(([name,a,b])=>({name,a,b})),injections:sources.map(node=>({node}))
});
const fork=graph(['x','y','z'],['base','cap','idle'],[
  ['L','base','x'],['R','y','x'],['W','x','y'],['H','y','cap'],
  ['other','z','base'],['direct','cap','base'],['back','base','cap']
],['y','z','y','x']);
const query=(...queries)=>planNetwork({...fork,queries}).components;

test('fixed values separate dependency graphs and never cause extra solves',()=>{
  const all=query();
  assert.deepEqual(all.map(g=>g.unknown),[['x','y'],['z'],[],[]]);
  assert.deepEqual(all.map(g=>g.outputs),[
    ['x','y','base','cap','L','R','W','H'],['z','other'],['direct','back'],['idle']
  ]);
  const [a]=query('W','base','y','W');
  assert.deepEqual(a.nodes,['x','y','base','cap']);
  assert.deepEqual(a.fixed,['base','cap']);
  assert.deepEqual(a.injections,[0,2,3]);
  assert.deepEqual(a.links,['L','R','W','H']);
  assert.deepEqual(a.outputs,['W','base','y']);
  assert.deepEqual(a.steps,[{pivot:'x',neighbors:['y','base']},{pivot:'y',neighbors:['base','cap']}]);
  assert.equal(a.fill,1);
  assert.deepEqual(query('base'),[{nodes:['base'],fixed:['base'],unknown:[],links:[],
    injections:[],outputs:['base'],steps:[],fill:0}]);
  const [b]=query('back');
  assert.deepEqual(b.links,['direct','back']);
  assert.deepEqual(b.nodes,['base','cap']);
  assert.deepEqual(b.outputs,['back']);
  assert.deepEqual(b.steps,[]);
  assert.equal(query('other')[0].injections[0],1);
  assert.equal(query('other','base','direct').flatMap(g=>g.outputs).filter(k=>k==='base').length,1);
});

test('minimum fill precedes degree and deterministic tie breaking. No fixed-fixed fill',()=>{
  const pairs=['ab','af','bc','bg','bh','cg','ch'];
  const fixture=graph(['a','b','c'],['f','g','h'],pairs.map(p=>[p,p[0],p[1]]));
  const [g]=planNetwork(fixture).components;
  // c has degree three but zero fill. Eliminating a first costs one edge.
  assert.deepEqual(g.steps,[
    {pivot:'c',neighbors:['b','g','h']},
    {pivot:'a',neighbors:['b','f']},
    {pivot:'b',neighbors:['f','g','h']}
  ]);
  assert.equal(g.fill,1);
  const reverse=fixture.links.slice().reverse();
  assert.deepEqual(planNetwork({...fixture,links:reverse}).components[0].steps,g.steps);
  const chain=graph(['middle','left','right'],['ground'],[
    ['ml','middle','left'],['mr','middle','right'],['ref','middle','ground']
  ]);
  assert.deepEqual(planNetwork(chain).components[0].steps.map(s=>s.pivot),['left','right','middle']);
});

// Numeric evaluation of the symbolic schedule. Each pivot is eliminated
// by a star-to-mesh conductance transformation, then recovered in reverse.
function replay(net,plan){
  const edges=new Map(net.links.map(e=>[e.name,e]));
  const prescribed=new Map(net.nodes.filter(s=>s.fixed).map(s=>[s.name,s.value]));
  const result=new Map();
  for(const g of plan.components){
    const V=new Map(g.fixed.map(n=>[n,prescribed.get(n)]));
    const I=new Map(g.unknown.map(n=>[n,0]));
    const G=new Map(g.nodes.map(n=>[n,new Map()]));
    function add(a,b,x){
      const w=(G.get(a).get(b)??0)+x;
      G.get(a).set(b,w);G.get(b).set(a,w);
    }
    for(const name of g.links){
      const {a,b,weight}=edges.get(name);
      if(a!==b)add(a,b,weight);
    }
    for(const i of g.injections){
      const {node,value}=net.injections[i];
      I.set(node,I.get(node)+value);
    }
    const stack=[],active=new Set(g.unknown);
    let fill=0;
    for(const {pivot,neighbors} of g.steps){
      assert.ok(active.delete(pivot));
      const weights=G.get(pivot);
      assert.deepEqual(neighbors,g.nodes.filter(x=>weights.has(x)));
      const total=[...weights.values()].reduce((s,x)=>s+x,0);
      assert.ok(total>0);
      stack.push({pivot,weights,total,injected:I.get(pivot)});
      for(const [i,a] of neighbors.entries()){
        G.get(a).delete(pivot);
        const factor=weights.get(a)/total;
        if(active.has(a))I.set(a,I.get(a)+factor*I.get(pivot));
        for(const b of neighbors.slice(i+1)){
          if(!active.has(a)&&!active.has(b))continue;
          if(!G.get(a).has(b))fill++;
          add(a,b,factor*weights.get(b));
        }
      }
    }
    assert.equal(active.size,0);
    assert.equal(g.fill,fill);
    for(const {pivot,weights,total,injected} of stack.reverse()){
      let rhs=injected;
      for(const [n,w] of weights)rhs+=w*V.get(n);
      V.set(pivot,rhs/total);
    }
    for(const name of g.outputs){
      assert.ok(!result.has(name));
      const e=edges.get(name);
      result.set(name,e?e.weight*(V.get(e.a)-V.get(e.b)):V.get(name));
    }
  }
  return result;
}

// Independent dense reference. Assemble all rows (including every fixed
// value), factor with Householder QR in declaration order and backsolve.
// It has no access to the dependency graph, chosen pivots or fill edges.
function dense(net){
  const n=net.nodes.length,index=new Map(net.nodes.map((s,i)=>[s.name,i]));
  const A=Array.from({length:n},()=>new Float64Array(n+1));
  for(const [i,s] of net.nodes.entries())if(s.fixed){A[i][i]=1;A[i][n]=s.value;}
  for(const {a,b,weight} of net.links){
    const i=index.get(a),j=index.get(b);
    if(!net.nodes[i].fixed){A[i][i]+=weight;A[i][j]-=weight;}
    if(!net.nodes[j].fixed){A[j][j]+=weight;A[j][i]-=weight;}
  }
  for(const {node,value} of net.injections)A[index.get(node)][n]+=value;
  for(let k=0;k<n;k++){
    const u=A.slice(k).map(row=>row[k]),length=Math.hypot(...u);
    if(length<1e-11)return null;
    u[0]+=u[0]<0?-length:length;
    const h=2/u.reduce((s,x)=>s+x*x,0);
    for(let j=k;j<=n;j++){
      const p=h*u.reduce((s,x,i)=>s+x*A[k+i][j],0);
      for(let i=0;i<u.length;i++)A[k+i][j]-=p*u[i];
    }
  }
  const x=new Float64Array(n);
  for(let i=n-1;i>=0;i--){
    let v=A[i][n];
    for(let j=i+1;j<n;j++)v-=A[i][j]*x[j];
    x[i]=v/A[i][i];
  }
  const out=new Map(net.nodes.map((s,i)=>[s.name,x[i]]));
  for(const e of net.links)out.set(e.name,e.weight*(out.get(e.a)-out.get(e.b)));
  return out;
}

test('all floating islands including singletons are diagnosed independently of queries',()=>{
  const input=graph(['u','v','floating','w','valid'],['base'],[
    ['vw','v','w'],['uv','u','v'],['anchor','valid','base']
  ]);
  const net={...input,nodes:input.nodes.map(s=>({...s,value:1})),links:input.links.map(e=>({...e,weight:1}))};
  assert.equal(dense(net),null);
  for(const queries of [[],['valid'],['anchor'],['u'],['base'],['floating']]){
    const p=planNetwork({...net,queries});
    assert.deepEqual(p.unanchored,[['u','v','w'],['floating']]);
    for(const g of p.components)assert.ok(g.fixed.length>0);
    if(['u','floating'].includes(queries[0]))assert.equal(p.components.length,0);
  }
});

test('random positive networks, parallel links and repeated sources agree with whole-system QR',()=>{
  let seed=0x485741;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const pick=n=>Math.floor(n*random());
  for(let trial=0;trial<100;trial++){
    const n=2+pick(12),links=[],injections=[];
    const nodes=Array.from({length:n},(_,i)=>({name:'n'+i,fixed:i===0||random()<.24,value:10*random()-5}));
    function wire(i,j){
      links.push({name:'e'+links.length,a:nodes[i].name,b:nodes[j].name,weight:.2+3*random()});
    }
    for(let i=1;i<n;i++){
      if(!nodes[i].fixed){
        wire(i,pick(i));
        for(let j=pick(4);j>0;j--)injections.push({node:nodes[i].name,value:8*random()-4});
      }
    }
    for(let i=pick(n*2)+1;i>0;i--){
      const a=pick(n),b=(a+1+pick(n-1))%n;
      wire(a,b);
      if(random()<.4)wire(b,a);
    }
    const net={nodes,links,injections},oracle=dense(net);
    const keys=[...oracle.keys()];
    for(const queries of [[],[keys[pick(keys.length)],keys[pick(keys.length)]]]){
      const plan=planNetwork({...net,queries});
      assert.deepEqual(plan.unanchored,[]);
      const measured=replay(net,plan);
      assert.deepEqual(new Set(measured.keys()),new Set(queries.length?queries:keys));
      for(const [k,x] of measured){
        const y=oracle.get(k);
        assert.ok(Math.abs(x-y)<2e-10*(1+Math.abs(y)),trial+' '+k+' '+x+' vs '+y);
      }
    }
  }
});

test('bounds and names are checked before planning. The maximum count supports parallel edges',()=>{
  const nodes=Array.from({length:128},(_,i)=>({name:'x'+i,fixed:true}));
  const links=Array.from({length:512},(_,i)=>({name:'f'+i,a:'x0',b:'x1'}));
  assert.equal(planNetwork({nodes,links,queries:['f3']}).components[0].links.length,512);
  assert.throws(()=>planNetwork({nodes:[...nodes,nodes[0]],links}),RangeError);
  assert.throws(()=>planNetwork({nodes,links:[...links,links[0]]}),RangeError);
  assert.throws(()=>planNetwork({...fork,queries:['unknown']}),/unknown network query/);
  assert.throws(()=>planNetwork({...fork,injections:[{node:'missing'}]}),/unknown network node/);
});
