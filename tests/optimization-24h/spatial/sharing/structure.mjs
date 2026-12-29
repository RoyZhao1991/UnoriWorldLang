import assert from 'node:assert/strict';

export function auditStructure(planNetwork){
  const plots=[];
  for(const n of [2,3,4,5,6,8,10,16,24,31,32,64]){
    const names=Array.from({length:n},(_,i)=>'b'+i);
    const nodes=[{name:'air',fixed:true},...names.map(name=>({name,fixed:false}))];
    const links=(allowed)=>names.flatMap((a,i)=>[{name:a+'air',a,b:'air'},...names.flatMap((b,j)=>i<j&&allowed(i,j)?[{name:a+'_'+b,a,b}]:[])]);
    function stats(list){
      let plan;
      try{plan=planNetwork({nodes,links:list});}
      catch(e){
        if(!(e instanceof RangeError)||list.length<=512)throw e;
        return {links:list.length,excluded:e.message};
      }
      assert.equal(plan.unanchored.length,0);assert.equal(plan.components.length,1);
      const c=plan.components[0];
      assert.equal(c.steps.length,n);
      const pairs=c.steps.reduce((s,x)=>s+x.neighbors.length*(x.neighbors.length-1)/2,0);
      return {links:list.length,pairs,fill:c.fill};
    }
    const dense=stats(links(()=>true));
    const chain=stats(links((i,j)=>i+1===j));
    const override=stats(links((i,j)=>i+1===j||i===0&&j===n-1));
    const k=Math.ceil(Math.sqrt(n));
    const mesh=stats(links((i,j)=>j-i===k||i+1===j&&j%k!==0));
    assert.equal(dense.links,n*(n+1)/2);
    if(!dense.excluded)assert.equal(dense.pairs,n*(n-1)*(n+1)/6);
    assert.equal(chain.pairs,n-1);
    assert.equal(override.pairs,3*n-5);
    plots.push({n,dense,hypotheses:{chain,override,mesh}});
  }
  return plots;
}
