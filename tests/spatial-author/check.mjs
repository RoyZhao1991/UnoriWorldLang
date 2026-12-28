import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

// Reference geometry in units of 1/16 m. Slice by all face coordinates.
// Rasterization here has no finite grid spacing: every rectangular tile
// and every face fragment has exactly one owner on either side.
const axes=[0,1,2],cells=[0,1,2,3],unit=1/16;
const moving=[[2,3],[3,0],[3,1]],rest=[[0,1],[0,2],[1,2]];
const links=[...moving,...rest];
function geometry({travel,extent,capK}){
  const cap=travel.map((v,i)=>v+[0,2,1][i]);
  const solids=[
    [[0,0,1],[2,2,3],4],
    [[0,0,0],[4,4,1],8],
    [[2,0,1],[4,4,5],1.5],
    [cap,cap.map((v,i)=>v+extent[i]),capK]
  ];
  const widths=solids.map(([lo,hi])=>axes.map(i=>unit*(hi[i]-lo[i])));
  const cuts=axes.map(i=>[...new Set(solids.flatMap(([lo,hi])=>[lo[i],hi[i]]))].sort((a,b)=>a-b));
  const owners=new Map();
  for(let x=0;x+1<cuts[0].length;x++)for(let y=0;y+1<cuts[1].length;y++)for(let z=0;z+1<cuts[2].length;z++){
    const p=[x,y,z],center=p.map((j,i)=>(cuts[i][j]+cuts[i][j+1])*.5);
    for(const id of cells){
      const [lo,hi]=solids[id];
      if(!axes.every(i=>lo[i]<center[i]&&center[i]<hi[i]))continue;
      assert.ok(!owners.has(String(p)),'overlapping reference solids');
      owners.set(String(p),id);
    }
  }
  const exposed=cells.map(()=>0),area=cells.map(()=>cells.map(()=>0)),normal=cells.map(()=>cells.map(()=>null));
  for(const [key,id] of owners){
    const p=key.split(',').map(Number);
    const side=p.map((j,i)=>unit*(cuts[i][j+1]-cuts[i][j]));
    for(const i of axes)for(const sign of [-1,1]){
      const neighbor=p.slice();neighbor[i]+=sign;
      const other=owners.get(String(neighbor));
      if(other===id)continue;
      const patch=side[(i+1)%3]*side[(i+2)%3];
      if(other===undefined)exposed[id]+=patch;
      else {
        area[id][other]+=patch;
        const prior=normal[id][other];
        assert.ok(prior===null||i===prior);
        normal[id][other]=i;
      }
    }
  }
  for(const i of cells){
    const [x,y,z]=widths[i];
    assert.equal(area[i].reduce((a,b)=>a+b,exposed[i]),2*(x*y+x*z+y*z));
    for(const j of cells)assert.equal(area[i][j],area[j][i]);
  }
  return {area,normal,exposed,widths,k:solids.map(s=>s[2])};
}

// Binary inputs below are exact dyadics. Form the conductances, solve by
// Cramer's rule and compute signed fluxes in reduced rational arithmetic.
// Convert to binary64 only at the boundary with the measured outputs.
function ratio(n,d=1n){
  assert.notEqual(d,0n);
  if(d<0n){n=-n;d=-d;}
  let a=n<0n?-n:n,b=d;
  while(b)[a,b]=[b,a%b];
  return [n/a,d/a];
}
function f(x){
  assert.ok(Number.isFinite(x));
  let d=1n;
  while(!Number.isInteger(x)){x*=2;d*=2n;}
  return ratio(BigInt(x),d);
}
const zero=f(0),neg=([a,b])=>[-a,b];
const add=([a,b],[c,d])=>ratio(a*d+b*c,b*d);
const sub=(x,y)=>add(x,neg(y));
const mul=([a,b],[c,d])=>ratio(a*c,b*d);
const div=([a,b],[c,d])=>ratio(a*d,b*c);
const val=([a,b])=>Number(a)/Number(b);
function det(rows){
  if(rows.length===1)return rows[0][0];
  return rows[0].reduce((acc,x,j)=>{
    const minor=rows.slice(1).map(row=>row.filter((_,k)=>k!==j));
    return add(acc,mul(j%2?neg(x):x,det(minor)));
  },zero);
}
function reference(input){
  const {area,normal,exposed,widths,k}=geometry(input);
  const air=exposed.map(v=>f(input.film*v));
  const G=cells.map(i=>cells.map(j=>{
    const axis=normal[i][j];
    if(axis===null)return zero;
    const patch=f(area[i][j]);
    const half=r=>div(f(widths[r][axis]/2),mul(f(k[r]),patch));
    const resistance=add(add(half(i),half(j)),div(f(input.barrier),patch));
    return div(f(1),resistance);
  }));
  const matrix=G.map((row,i)=>row.map((g,j)=>i===j?row.reduce(add,air[i]):neg(g)));
  const q=[input.mainWatts,0,input.railWatts,0].map(f);
  const denom=det(matrix);
  const theta=cells.map(col=>div(det(matrix.map((row,i)=>row.map((v,j)=>j===col?q[i]:v))),denom));
  const conv=theta.map((v,i)=>mul(v,air[i]));
  assert.deepEqual(conv.reduce(add,zero),q.reduce(add,zero));
  const flux=([i,j])=>val(mul(G[i][j],sub(theta[i],theta[j])));
  return {
    temps:theta.map(v=>val(add(f(input.ambient),v))),
    mobile:moving.map(flux),staticFlux:rest.map(flux),toAir:conv.map(val),
    exposed,patches:moving.map(([i,j])=>area[i][j]),
    gains:moving.map(([i,j])=>val(G[i][j]))
  };
}

// capDie contact kind in this table is specified independently, including
// zero-area incidence. Inputs are complete each tick, never cumulative.
const seed={travel:[0,0,0],extent:[2,2,2],mainWatts:12,railWatts:3,capK:2,
  ambient:20,film:8,barrier:1/256};
const frames=[
  ['flush',3,{}],
  ['overhang',3,{travel:[-1,0,0]}],
  ['slot',0,{travel:[0,1,0],railWatts:-1}],
  ['raised',3,{travel:[0,0,1]}],
  ['edge',2,{travel:[0,0,2]}],
  ['corner',1,{travel:[-2,0,2]}],
  ['west',3,{travel:[-2,-2,0]}],
  ['above',3,{travel:[0,-2,2],barrier:0}],
  ['small',3,{travel:[.5,0,0],extent:[1,.5,1.5],capK:.875}],
  ['detached',0,{travel:[-.5,.25,.25],railWatts:2.25}],
  ['cold',3,{ambient:-5,film:12,capK:4.75,barrier:0,mainWatts:-8,railWatts:-1}],
  ['idle',3,{ambient:25,mainWatts:0,railWatts:0}],
  ['zero-width',null,{extent:[0,2,2]},7],
  ['reversed',null,{extent:[2,-1,2]},7],
  ['overlap',4,{travel:[0,-1,0]},8],
  ['contains',5,{travel:[-1,-3,-.5],extent:[4,4,3]},8],
  ['inside',6,{travel:[.5,-1.5,.5],extent:[1,1,1]},8],
  ['identical',7,{travel:[0,-2,0]},8],
  ['unspecified',null,{barrier:-1},9],
  ['insulating-solid',null,{capK:0},10],
  ['negative-film',null,{film:-1},10],
  ['no-sink',null,{film:0},11],
  ['restored',3,{}]
].map(([label,kind,edits,code=0])=>{
  const input={...seed,...edits};
  const exact=code?null:reference(input);
  return {label,kind,input,code,exact};
});
assert.deepEqual(frames[0].exact.exposed,[12/256,32/256,48/256,12/256]);
assert.deepEqual(frames[0].exact.patches,[4/256,4/256,4/256]);

const path=name=>fileURLToPath(new URL(name,import.meta.url));
const tokenizer=process.argv.includes('--tokens')?createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base'):null;
for(const name of ['first.wl.txt','plate.wl','bare.wl']){
  const file=readFileSync(path(name),'utf8');
  const net=file.match(/^network [^}]+}\n/m)[0];
  const count=s=>({lines:s.trimEnd().split('\n').length,bytes:Buffer.byteLength(s),
    ...(tokenizer?{tokens:tokenizer.encode(s).length}:{})});
  console.log(name,JSON.stringify({...count(file),network:count(net),sha256:createHash('sha256').update(file).digest('hex')}));
}
console.log('reference',JSON.stringify(frames[0].exact));
if(process.argv.includes('--reference'))process.exit(0);

const {compile}=await import('../../src/compile.mjs');
const {instantiate}=await import('../../wl.mjs');
const {ports}=await import('../../runtime/ports.js');
const {validate}=await import('../../verify/index.mjs');
function sample(file,opt){
  const c=compile(path(file),{portable:true,opt,verify:validate});
  if(opt)assert.ok(c.proof.ok);
  // These counts are checked after the independent model is complete.
  // They show that a probe only observes a connection.
  const [plan]=c.report.networks;
  assert.equal(plan.relations.length,10);
  assert.equal(plan.balances.length,4);
  assert.equal(plan.queries.length,file==='bare.wl'?2:14);
  assert.deepEqual(c.diags.json(),[]);
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  return input=>{api.write(input);w.tick();return api.read();};
}

for(const opt of [true,false]){
  const run=sample('plate.wl',opt),bare=sample('bare.wl',opt);
  const stats={valid:0,rejected:0,values:0,maxTemp:0,maxFlux:0,maxGain:0,maxImbalance:0,maxResidual:0};
  const compare=(actual,expected,field,label,tolerance)=>{
    assert.equal(actual.length,expected.length);
    for(const [i,x] of actual.entries()){
      const error=Math.abs(x-expected[i]);
      assert.ok(error<=tolerance,JSON.stringify({label,field,i,x,reference:expected[i],error,tolerance}));
      stats.values++;
      if(field)stats[field]=Math.max(stats[field],error);
    }
  };
  let first;
  for(const {label,input,code,kind,exact} of frames){
    const r=run(input),b=bare(input);
    if(process.argv.includes('--details'))console.log(label,JSON.stringify({r,b}));
    assert.equal(r.code,code,label+' full');assert.equal(b.code,code,label+' bare');
    if(kind!==null)assert.equal(r.kindY,kind,label+' geometry');
    if(code){
      for(const q of [r.temps,r.mobile,r.staticFlux,r.toAir,b.temps])assert.ok(q.every(x=>x===0),label);
      stats.rejected++;
      continue;
    }
    if(label==='flush')first=r;
    if(label==='restored')assert.deepEqual(r,first);
    stats.valid++;
    assert.equal(r.lawY,kind===3?input.barrier===0?1:2:0,label+' conduction');
    assert.equal(r.lawAir,3,label+' convection');
    compare(r.temps,exact.temps,'maxTemp',label,6e-5);
    compare(b.temps,[exact.temps[3],exact.temps[0]],'maxTemp',label,6e-5);
    for(const key of ['mobile','staticFlux','toAir'])compare(r[key],exact[key],'maxFlux',label,5e-5);
    for(const key of ['patches','exposed'])compare(r[key],exact[key],null,label,0);
    compare(r.gains,exact.gains,'maxGain',label,1e-6);
    const balance=r.toAir.slice();
    for(const [k,flux] of [...r.mobile,...r.staticFlux].entries()){
      const [i,j]=links[k];
      balance[i]+=flux;balance[j]-=flux;
    }
    const powers=[input.mainWatts,0,input.railWatts,0];
    for(const [i,x] of balance.entries())stats.maxImbalance=Math.max(stats.maxImbalance,Math.abs(x-powers[i]));
    assert.ok(stats.maxImbalance<=1e-4,label+' independent nodal balance');
    assert.ok(r.error>=0&&r.error<=1e-4,label+' residual');
    stats.maxResidual=Math.max(stats.maxResidual,r.error);
  }
  // A one-ulp gap at the near y coordinate breaks contact. The same
  // small displacement in the opposite direction is a volume overlap.
  const gap=run({...seed,travel:[0,2**-22,0]});
  assert.deepEqual([gap.code,gap.kindY,gap.lawY,gap.patches[1],Math.abs(gap.mobile[1])],[0,0,0,0,0]);
  const overlap=run({...seed,travel:[0,-(2**-22),0]});
  assert.deepEqual([overlap.code,overlap.kindY],[8,4]);
  assert.deepEqual(run(seed),first);
  console.log(opt?'default':'-O0',JSON.stringify(stats));
}
