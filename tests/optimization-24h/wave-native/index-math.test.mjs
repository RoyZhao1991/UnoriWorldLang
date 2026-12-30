// Node only. Both programs execute through the public compiler and Wasm ABI.
// Keep the fixtures independent of any one rendering or GPU setup.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {validate} from '../../../verify/index.mjs';

function harmonics(k,t){
  const a=2*Math.PI*(k%251)/251;
  return .75*Math.sin(a-t)+.125*Math.cos(3*a+2*t);
}
function tiles(k,t){
  const row=Math.floor(k/317),x=(k%317%19-9)*.09375,y=(row%13-6)*.125;
  const glaze=.56+.24*(Math.floor(row/13)%2);
  return glaze*(.6+.4*Math.cos(2*Math.hypot(1,x,Math.SQRT2*y)+x-t));
}

const drive={name:'harmonics',field:'amplitude',n:100403,expected:harmonics,groups:[251,251]};
const sheet={name:'tiles',field:'luminance',n:62449,expected:tiles,groups:[133]};
// At nonzero offsets j and k are different. Never reuse the full sweep's
// global indices for the packet-relative expression.
const relative={...drive,relative:true,edit:s=>s.replace('k%251','j%251')};
const direct={...drive,direct:true,edit:s=>s.replace('    let k=first+j\n','')
  .replace('k%251','j%251').replace('amplitude[k]','amplitude[j]')};
const signed={...drive,signed:true,groups:[2],expected:(k,t)=>(k%2?0:-0)*t,
  edit:s=>s.replace(/let angle=.*\n    amplitude.*\n/,
    'let x=(f32((k%2)*2-1)*0.0)*t\n    amplitude[k]=x*(1.5+cos(x))\n')};
const unique={...drive,edit:s=>s.replace('f32(k%251)*(6.2831853/251.0)','f32(k)*0.00006103515625'),
  groups:undefined,
  expected(k,t){
    const a=k/16384;
    return .75*Math.sin(a-t)+.125*Math.cos(3*a+2*t);
  }};
const counted={...sheet,groups:undefined,counter:true,edit:s=>s.replace('on tick(dt){','output visits:i32=0\non tick(dt){')
  .replace('    luminance[k]=','    visits+=1\n    luminance[k]=')};

function programs({name,edit,n}){
  const file=fileURLToPath(new URL('./'+name+'.wl',import.meta.url));
  const text=readFileSync(file,'utf8'),source=edit?edit(text):text;
  if(edit)assert.notEqual(source,text);
  const readFile=path=>path===file?source:defaultRead(path);
  const models=[{indexMath:false},{}].map(options=>{
    const m=compile(file,{readFile,portable:true,verify:validate,...options});
    assert.ok(m.proof.ok);assert.deepEqual(m.diags.json(),[]);
    const bounds=m.obligations.find(x=>x.msg==='index out of range for [f32; '+n+']');
    assert.equal(bounds?.status,'retained','the dynamic destination index must stay checked');
    return m;
  });
  assert.equal(models[0].report.indexMath,undefined);
  assert.deepEqual(models[0].meta.state,models[1].meta.state);
  assert.deepEqual(models[0].meta.stateRange,models[1].meta.stateRange);
  return models;
}

function exercise(t,workload){
  const {name,n,field,expected,counter,groups}=workload;
  const models=programs(workload);
  const [a,b]=models.map(instantiate);
  const plans=models[1].report.indexMath;
  let scratch;
  if(groups){
    assert.equal(plans?.length,1,'expected exactly one specialized loop');
    assert.deepEqual(plans[0].groups.map(g=>g.classes),groups);
    assert.equal(models[1].proof.indexPartitions,groups.length);
    assert.notEqual(models[0].report.codeBytes,models[1].report.codeBytes,'no change in executable code');
    const end=models[1].report.memoryBytes,size=plans[0].scratchBytes;
    assert.ok(size>0&&end-size>=models[0].report.memoryBytes);
    scratch=new Uint8Array(b.i32.buffer,end-size,size);
  }else assert.equal(plans,undefined,'no repeated arguments or loop carries a side effect');
  const [start,end]=a.meta.stateRange;
  const addr=key=>a.meta.state[name+'.'+key].addr/4;
  const base=addr(field);
  assert.equal(a.meta.state[name+'.'+field].words,n);
  const bytes=p=>Buffer.from(p.i32.buffer,start,end-start);
  const left=bytes(a),right=bytes(b);
  let ticks=0,checked=0,maxError=0,visits=0;
  function same(){
    if(!left.equals(right)){
      const i=left.findIndex((v,i)=>v!==right[i]);
      assert.fail(name+' tick '+ticks+' differs at state byte '+i+' ('+left[i]+' vs '+right[i]+')');
    }
  }
  function reset(){
    a.init();b.init();same();visits=0;
  }
  function step(first,samples,rate,trap=false){
    const prev=a.i32.slice(base,base+n);
    // All scratch words, including class IDs, are untrusted across calls.
    scratch?.fill(ticks%2?0xff:0xa5);
    const phase=Math.fround(a.f32[addr('phase')]+Math.fround(rate));
    const errors=[];
    for(const p of [a,b]){
      p.i32[addr('first')]=first;
      p.i32[addr('samples')]=samples;
      p.f32[addr('rate')]=rate;
      try{p.tick();}catch(e){errors.push(e.message);}
    }
    ticks++;
    if(trap){
      assert.equal(errors.length,2);
      assert.match(errors[0],/trap: index out of range/);
      assert.equal(errors[0],errors[1]);
    }else assert.deepEqual(errors,[]);
    same();
    assert.equal(a.f32[addr('phase')],phase);
    // A trapping final iteration must retain all earlier stores without
    // executing any later ones. Counter increments precede the store.
    const offset=workload.direct?0:first;
    const lo=Math.max(0,Math.min(n,offset));
    const writes=offset<0?0:Math.max(0,Math.min(samples,n-offset));
    const hi=lo+writes;
    assert.deepEqual(a.i32.subarray(base,base+lo),prev.subarray(0,lo));
    assert.deepEqual(a.i32.subarray(base+hi,base+n),prev.subarray(hi));
    if(counter){
      visits+=writes+Number(trap);
      assert.equal(a.i32[addr('visits')],visits);
    }
    for(let k=lo;k<hi;k++){
      const ref=expected(workload.relative?k-first:k,phase);
      if(workload.signed&&!Object.is(a.f32[base+k],ref))assert.fail('wrong zero sign at '+k);
      const err=Math.abs(a.f32[base+k]-ref);
      if(!(err<2e-6))assert.fail(name+' step '+ticks+' sample '+k+' absolute error '+err);
      maxError=Math.max(maxError,err);
    }
    checked+=writes;
  }
  reset();
  step(0,n,.03125);
  // Independent external writes include payloads which must survive
  // changes elsewhere in the table, even after a full accelerated sweep.
  for(const p of [a,b]){
    p.i32[base]=0x80000000;
    p.i32[base+n-1]=0x7fc00321;
  }
  step(17,487,-.125);
  step(n,0,.375);
  step(-1,0,.375);
  step(0,1,.125);
  step(n-1,1,-.0625);
  step(1,n-1,.1875);
  for(let i=0;i<28;i++){
    const count=i%3===0?n:(9187+i*719)%n;
    const first=(1023+i*9199)%(n-count+1);
    step(first,count,i%4===0?-.27:.058+i*.003);
  }
  const invalid=workload.direct?[[0,n+1],[4,n+7]]:
    [[-1,n],[1,n],[n-3,7],[n,1],[2147483647,3],[-2147483648,1]];
  for(const [first,count] of invalid){
    reset();step(0,n,.125);step(first,count,.25,true);
  }
  t.diagnostic(JSON.stringify({name,ticks,checked,maxError,plans:plans??[]}));
}

test('periodic acoustic array with two changing harmonics',t=>exercise(t,drive));
test('anisotropic relief and two materials under changing light',t=>exercise(t,sheet));
test('a packet-relative j expression writes to the absolute k destination',t=>exercise(t,relative));
test('direct j destination ignores an unrelated nonzero offset',t=>exercise(t,direct));
test('opposite signed zero arguments retain distinct classes and outputs',t=>exercise(t,signed));
test('distinct static arguments do not need an index table',t=>exercise(t,unique));
test('observable side effects keep scalar ordering even on a trapping iteration',t=>exercise(t,counted));
