import test from 'node:test';
import assert from 'node:assert/strict';
import {check} from '../src/check.mjs';
import {stepFacts} from '../src/step-facts.mjs';
import {Diags} from '../src/diag.mjs';
import {build,mem,src,VIEW} from './util.mjs';

const program=`
storage signal:[f32;299]
storage field:[vec4;299]
storage echo:[vec4;299]
@equation fn law(x:f32,p:f32)->f32{return x+0.4*sin(x)-p}
compute fit(i) frame -> field {
  let s=law_solve(0.0,0.0005,signal[i])
  return vec4(s.point,s.residual,s.det,f32(s.status))
}
compute passon(i) frame -> echo {return field[i]}
`;
const wgsl=(s,seedGuards=true)=>build(s,{seedGuards}).meta.frameRanges[0].joined;
const solver=()=>{
  const d=new Diags(),p=check(mem,src(program+VIEW).readFile,d,{},[]);
  assert.deepEqual(d.errors,[]);
  return p.fns.find(x=>x.name==='law_solve');
};

test('static guards only on the proven variant, no leak to second tolerance or dynamic calls',()=>{
  const checked=wgsl(program);
  const share=options=>build(program,options).report.frameMath[0].shared;
  assert.deepEqual(share({}).invariantChecks,[{solver:'law_solve',eliminatedPerStep:4}]);
  assert.equal(share({seedGuards:false}).invariantChecks,undefined);
  assert.match(checked,/step1_dchecked/);
  assert.doesNotMatch(checked,/usable\(v_point\)|usable\(v_tolerance\)|v_iteration < 0i|v_tolerance < 0\.0f/);
  for(const operand of ['v_j.value_','v_j.dx_','v_correction','v_next'])
    assert.ok(checked.includes('usable('+operand+')'));
  assert.match(wgsl(program,false),/usable\(v_point\)/);
  assert.match(wgsl(program.replace('0.0005','signal[i]')),/usable\(v_tolerance\)/);
  for(const other of ['0.004','signal[i]','-0.002']){
    const code=wgsl(program.replace('return vec4(s.point',
      'let r=law_solve(0.0,'+other+',signal[i]);return vec4(r.point'));
    assert.match(code,/step1_dchecked/);
    assert.match(code,/usable\(v_tolerance\)/);
  }
});

test('changed transfer function, mutable point and lost postcondition cannot prove availability',()=>{
  const tol=Math.fround(.002);
  for(const malformed of [-1,2**-132,Infinity,NaN,undefined])assert.equal(stepFacts(solver(),0,malformed),undefined);
  const f=solver(),loop=f.body.body[1],step=loop.body.body[0].e.call.fn;
  const ss=step.body.body,post=ss.at(-5);
  assert.equal(stepFacts(f,0,tol).removed,4);
  // A different function with the same name does not convey the fact.
  post.c.a.call.fn={...post.c.a.call.fn};
  assert.equal(stepFacts(f,0,tol).removed,3);
  ss.at(-2).e.ref.mut=true;
  assert.equal(stepFacts(f,0,tol),undefined);
  const g=solver();
  g.body.body[1].body.body[2].e.name='residual';
  assert.equal(stepFacts(g,0,tol),undefined);
  const h=solver(),ss2=h.body.body;
  const extra={...ss2[2],e:{...ss2[2].e}};
  ss2.push(extra);
  const {sites}=stepFacts(h,0,tol);
  assert.equal(sites.size,2);
  assert.ok(sites.has(ss2[2].e)&&!sites.has(extra.e));
  ss2.length=2;
  assert.equal(stepFacts(h,0,tol),undefined);
});

// Test the exact changed AST, including subnormal and non-finite dynamic
// inputs. All statements after this branch remain the same objects.
test('all reachable point/tolerance classes preserve entry branch on adversarial jet values',()=>{
  const f=solver(),normal=2**-126,denorm=2**-149,max=Math.fround(3.4028234e38);
  const values=[0,-0,normal,-normal,1,-1,max,-max,.25,-.125];
  const dynamic=[...values,denorm,-denorm,normal-denorm,-normal+denorm,NaN,Infinity,-Infinity];
  let cases=0;
  for(const epsilon of [0,normal,.125,max]){
    const {original,specialized}=stepFacts(f,0,epsilon);
    const [p,j,eps,it]=original.params.map(a=>a.v);
    const vars=new Map([[eps,epsilon]]);
    const old=original.body.body,now=specialized.body.body;
    for(const [i,s] of old.entries())if(i!==1)assert.equal(now[i],s);
    assert.equal(old[1].a,now[1].a);
    function evalGuard(e){
      if(e.k==='name')return vars.get(e.ref);
      if(e.k==='member')return evalGuard(e.a)[e.name];
      if(e.k==='int'||e.k==='float')return e.v;
      if(e.k==='call'&&e.call.fn.name==='usable'){
        const x=evalGuard(e.args[0]);
        return x===0||Number.isFinite(x)&&Math.abs(x)>=normal;
      }
      if(e.op==='!')return !evalGuard(e.a);
      if(e.op==='||')return evalGuard(e.a)||evalGuard(e.b);
      if(e.op==='<')return evalGuard(e.a)<evalGuard(e.b);
      assert.fail('unrecognized guard');
    }
    for(const point of values)for(const step of [0,1,12]){
      vars.set(p,point);vars.set(it,step);
      for(const value of dynamic)for(const dx of dynamic){
        vars.set(j,{value,dx});
        assert.equal(evalGuard(now[1].c),evalGuard(old[1].c));
        cases++;
      }
    }
  }
  assert.equal(cases,34680);
});
