import assert from 'node:assert/strict';

export function inspectPlan(plan){
  const owner=()=>({locals:[]});
  const local=(flags={})=>({name:'same',k:'local',mut:false,...flags});
  function trial(expected,make,words=5){
    const outer=owner(),v=local();
    const sites=Array.from({length:4},(_,i)=>{
      const arg={ty:{words},k:'name',ref:v};
      const site={exprs:[arg],owner:outer,mask:[0,1,2],record:{}};
      make(site,arg,v,i);
      site.input=site.mask.map(n=>({o:'l',id:n,t:'f32'}));
      return site;
    });
    const plans=plan(sites);
    const actual=plans.flatMap(p=>p.active.map(a=>a.uses.length));
    assert.deepEqual(actual,expected);
    return actual;
  }
  const out={
    immutable:trial([4],()=>{}),
    multipleOwners:trial([],s=>s.owner=owner()),
    shadowed:trial([],(_,e)=>e.ref=local()),
    mutable:trial([],(_,e,v)=>v.mut=true),
    loop:trial([],(_,e,v)=>v.loop=true),
    outsideProof:trial([],s=>s.exprs=null),
    state:trial([],(_,e,v)=>v.k='state'),
    disjointMasks:trial([], (s,_e,_v,i)=>{if(i%2)s.mask=[0,1,4];}),
    partial:trial([3],(s,_e,_v,i)=>{if(i===3)s.mask=[0,1,4];}),
    noGain:trial([],s=>s.mask=[0]),
  };
  return out;
}
