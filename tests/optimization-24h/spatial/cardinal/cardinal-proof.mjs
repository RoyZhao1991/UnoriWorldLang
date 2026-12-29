// The test-only wrapper exposes the existing internal predicate without
// changing it. Supported binary32 operands lie on the 2^-53 lattice.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {mem,src,VIEW,rng} from '../../../util.mjs';
import {compile as old} from '../../../../src/compile.mjs';
import {candidate as next,project,confirm} from './cardinal-source.mjs';
import {instantiate} from '../../../../wl.mjs';

const fixture=`use c from "std/contact"
input operands:vec4=vec4(0.0)
output result:i32=0
on tick(_dt){result=c.inspectPredicate(operands)}
`+VIEW;
const expose=`
pub fn inspectPredicate(v:vec4)->i32{
  let a=Box{center:vec3(v.x,0.0,0.0),half:vec3(1.0)}
  let b=Box{center:vec3(v.y,0.0,0.0),half:vec3(1.0)}
  return plane(a,b,frame(a),0,v.z,v.w)
}
`;
const locations=['hold',project].map(p=>resolve(p,'lib/contact.wl'));
const digest=s=>createHash('sha256').update(s).digest('hex');
const readers=locations.map(p=>readFileSync(p,'utf8'));
function predicate(compiler,i,opt){
  const c=compiler(mem,{...src(fixture,{[locations[i]]:readers[i]+expose}),opt});
  assert.deepEqual(c.diags.json(),[]);
  const w=instantiate(c);w.init();
  const at=c.meta.state['main.operands'].addr>>2,dst=c.meta.state['main.result'].addr>>2;
  return {run(v){w.f32.set(v,at);w.X.tick();return w.i32[dst];},state:Buffer.from(w.X.memory.buffer).subarray(...c.meta.stateRange)};
}
const F=Math.fround,scale=2**53;
const unit=x=>BigInt(x*scale);
const min=2**-30,max=2**50;
const supported=x=>Number.isFinite(x)&&F(x)===x&&(x===0||(Math.abs(x)>=min&&Math.abs(x)<=max));
const tail=(a,b,h)=>Math.abs(a)>=Math.abs(b)?F(b-F(h-a)):F(a-F(h-b));
const neighbor=(x,k)=>{
  const f=new Float32Array([x]);new Int32Array(f.buffer)[0]+=k;return f[0];
};
const sign=n=>n===0n?0:n>0n?1:-1;
function run(opt){
  const duo=[old,next].map((c,i)=>predicate(c,i,opt));
  const record={opt,total:0,proven:0,simple:0,pair:0,fallback:0,unresolved:0,signs:{},groups:{}};
  const witnesses={};
  const hash=createHash('sha256'),b=Buffer.alloc(20);
  function sample(tag,x,y,p,r){
    const v=[x,y,p,r];
    if(!v.every(supported))return;
    assert.ok(p>0&&r!==0);
    const d=F(y-x),h=F(d-p),e1=tail(y,-x,d),e2=tail(d,-p,h);
    const simple=e1===0&&e2===0,z=F(h-r),u=F(e1+e2);
    const pair=tail(h,-r,z)===0&&tail(e1,e2,u)===0;
    const safe=simple||pair;
    const a=duo[0].run(v),c=duo[1].run(v);
    if(a!==c)assert.fail(JSON.stringify({v,a,c,safe}));
    const exact=sign(unit(y)-unit(x)-unit(p)-unit(r));
    if(safe){
      if(simple){
        assert.equal(unit(h),unit(y)-unit(x)-unit(p));
        assert.equal(Math.sign(h-r),exact);
        record.simple++;
      }else{
        assert.equal(unit(z)+unit(u),unit(y)-unit(x)-unit(p)-unit(r));
        assert.equal(Math.sign(z+u),exact);
        record.pair++;
      }
      assert.equal(a,exact);
      record.proven++;
    }else record.fallback++;
    if(a!==2)assert.equal(a,exact);
    else record.unresolved++;
    for(const [j,x] of v.entries())b.writeFloatLE(x,j*4);
    b.writeInt32LE(c,16);hash.update(b);
    const key=[safe?'proven':'fallback',exact,c].join('/');
    if(!witnesses[key])witnesses[key]=v;
    record.signs[c]=(record.signs[c]??0)+1;
    const g=record.groups[tag]??={total:0,proven:0};
    g.total++;if(safe)g.proven++;record.total++;
  }
  const positive=[min,neighbor(min,1),2**-24,F(.007),F(.010),.5,neighbor(1,-1),1,neighbor(1,1),2**24,neighbor(max,-1),max];
  const offsets=[0,-0,...positive,...positive.map(v=>-v)];
  const signed=[...positive,...positive.map(v=>-v)];
  for(const x of offsets)for(const y of offsets)for(const p of positive)for(const r of signed)sample('cartesian',x,y,p,r);
  const random=rng(66891);
  const value=()=>F((1+random())*2**(Math.floor(80*random())-30));
  const randSign=()=>random()<.5?1:-1;
  for(let i=0;i<16384;i++){
    const p=value(),r=randSign()*value(),x=randSign()*value(),y=randSign()*value();
    sample('random',x,y,p,r);
    sample('balance',-p,r,p,r);
    for(const k of [-1,1])sample('oneUlp',-p,neighbor(r,k),p,r);
    sample('near',x,F(x+p+r),p,r);
  }
  assert.deepEqual(duo[0].state,duo[1].state);
  assert.ok(record.proven>1000&&record.fallback>1000);
  return {...record,witnesses,digest:hash.digest('hex')};
}
const out={project,utc:new Date(),node:process.version,library:readers.map(digest),integration:[true,false].map(confirm),predicate:[true,false].map(run)};
assert.equal(out.predicate[0].digest,out.predicate[1].digest);
console.log(JSON.stringify(out));
