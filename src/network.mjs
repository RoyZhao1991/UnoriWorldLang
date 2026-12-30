// Declarative passive networks of scalar and paired variables. Model checking, sparse elimination
// and output selection all precede ordinary WL type/effect checking.
import {planNetwork,sumTerms} from './network-plan.mjs';
import {retention,wrapRetained} from './network-retain.mjs';
import {inferRelations} from './network-space.mjs';
import {inferBodies} from './network-roles.mjs';
import {factorChoice,factorProgram} from './network-factors.mjs';
import {emitResponses} from './network-response.mjs';
import {decimalF32} from './types.mjs';

const fail=Symbol('invalid network');
const f=Math.fround;

// Arithmetic and pure helper calls cannot capture mutable state. A state-dependent
// boundary must be passed explicitly, which preserves the caller's effects.
function formula(e,params,constants,bad,seen=new Set()){
  if(e.k==='int'||e.k==='float'){
    if(!Number.isFinite(f(e.v)))bad(e.sp,'value is outside the f32 range');
    return f(e.v);
  }
  if(e.k==='name'){
    if(params.has(e.name))return params.get(e.name)==='f32'?e.name:
      {native:e,reads:[e.name],label:e.name};
    const d=constants.get(e.name);
    if(!d||seen.has(d))bad(e.sp,'expected an explicit f32 network parameter or a scalar constant', 'pass a dynamic value through the network parameters');
    if(constants.folded.has(d))return constants.folded.get(d);
    seen.add(d);
    const value=formula(d.e,new Map(),constants,bad,seen);
    seen.delete(d);
    // Preserve the original WL initializer, including typed conversions
    // and i32 operations, if not a literal-only scalar expression.
    const result=typeof value==='number'?value:{native:e,reads:[],label:e.name};
    constants.folded.set(d,result);
    return result;
  }
  if(e.k==='un'&&e.op==='-'){
    const a=formula(e.a,params,constants,bad,seen);
    return typeof a==='number'?-a:['-',0,a];
  }
  if(e.k==='bin'&&['+','-','*','/'].includes(e.op)){
    const a=formula(e.a,params,constants,bad,seen),b=formula(e.b,params,constants,bad,seen);
    if(e.op==='/'&&b===0)bad(e.b.sp,'zero divisor in network coefficient');
    if(typeof a!=='number'||typeof b!=='number')return [e.op,a,b];
    const v=f(e.op==='+'?a+b:e.op==='-'?a-b:e.op==='*'?a*b:a/b);
    if(!Number.isFinite(v))bad(e.sp,'non-finite network coefficient');
    return v;
  }
  if(e.k==='member'||(e.k==='call'&&(e.f.k==='name'||(e.f.k==='member'&&e.f.a.k==='name')))){
    // Keep helper arguments in their original types and evaluate the
    // complete call with the ordinary checker in live and pruned components.
    return nativeTerm(e,params,constants,bad);
  }
  bad(e.sp,'network values accept scalar parameters, constants and arithmetic','calculate any other expression in the caller');
}

function nativeTerm(e,params,constants,bad){
  const reads=new Set();
  function describeArg(a){
    if(a.k==='int'||a.k==='float')return String(a.v);
    if(a.k==='name'){
      if(params.has(a.name))reads.add(a.name);
      else if(!constants.has(a.name))bad(a.sp,'expected a network parameter or scalar constant');
      return a.name;
    }
    if(a.k==='member'&&(a.a.k==='name'||a.a.k==='member'))return describeArg(a.a)+'.'+a.name;
    if(a.k==='un'&&a.op==='-')return '-'+describeArg(a.a);
    if(a.k==='bin'&&['+','-','/','*'].includes(a.op))return '('+describeArg(a.a)+' '+a.op+' '+describeArg(a.b)+')';
    if(a.k==='call'&&(a.f.k==='name'||(a.f.k==='member'&&a.f.a.k==='name'))){
      const name=a.f.k==='name'?a.f.name:a.f.a.name+'.'+a.f.name;
      return name+'('+a.args.map(describeArg).join(', ')+')';
    }
    bad(a.sp,'unsupported network coefficient argument');
  }
  const label=describeArg(e);
  return {native:e,reads:[...reads],label};
}

function describe(d,constants,bad){
  if(Object.keys(d.attrs).some(k=>k!=='factor_reuse'))bad(d.sp,'only @factor_reuse is supported on a retained network');
  if(Object.hasOwn(d.attrs,'factor_reuse')){
    if(!d.retaining)bad(d.sp,'@factor_reuse requires a retained network');
    if(!['auto','off'].includes(d.attrs.factor_reuse))bad(d.sp,'@factor_reuse expects auto or off');
  }
  if(d.valueType&&(d.valueType.mod||!['f32','vec2'].includes(d.valueType.name)))
    bad(d.valueType.sp,'network unknowns must be f32 or vec2');
  const vector=d.valueType?.name==='vec2';
  const params=new Map(),names=new Set(['status','residual']);
  const nodes=[],links=[],flows=[],injections=[],queries=[],byName=new Map();
  if(d.params.length>128)bad(d.nsp,'a network accepts at most 128 parameters');
  for(const p of d.params){
    if(params.has(p.name))bad(p.sp,'duplicate network parameter '+p.name);
    params.set(p.name,p.tyx.name);
  }
  const spatial=inferRelations(d,bad,e=>nativeTerm(e,params,constants,bad));
  if(spatial)d={...d,rows:spatial.rows};
  for(const row of d.rows){
    const {sp,kind,name}=row;
    if(kind==='solve'){
      if(queries.includes(name))bad(sp,'duplicate network query '+name);
      queries.push(name);continue;
    }
    if(kind==='inject')injections.push({...row,node:name});
    else{
      if(names.has(name))bad(sp,'duplicate or reserved network quantity '+name);
      names.add(name);byName.set(name,row);
      if(kind==='node'||kind==='fixed')nodes.push({...row,fixed:kind==='fixed'});
      else if(kind==='flow')flows.push(row);
      else links.push(row);
    }
  }
  if(!queries.length)bad(d.nsp,'missing network query','end the model with solve and a list of node or link names');
  if(nodes.length>128||links.length+flows.length>512||injections.length>512||queries.length>128)
    bad(d.nsp,'network limit is 128 nodes, 512 links, 512 sources and 128 queried quantities');
  const quantity=e=>vector?{...nativeTerm(e,params,constants,bad),vector:true}:formula(e,params,constants,bad);
  const isNode=n=>['node','fixed'].includes(byName.get(n)?.kind);
  for(const r of [...nodes,...links,...flows,...injections]){
    if(!r.value)continue;
    if((r.kind==='potential'||r.kind==='response')&&r.value.k!=='call')
      bad(r.value.sp,r.kind+' requires a call to a '+(r.kind==='potential'?'@potential':'@equation')+' law');
    const v=r.expr=r.spatial??(['fixed','inject','flow'].includes(r.kind)?quantity(r.value):formula(r.value,params,constants,bad));
    if(r.kind==='inject'&&byName.get(r.name)?.kind!=='node')
      bad(r.sp,'inject needs an unknown node, found '+r.name,'a fixed potential has an implied reaction');
    if(r.a===undefined)continue;
    if(r.a===r.b)bad(r.sp,'link endpoints must be distinct');
    if(!isNode(r.a))bad(r.asp,'unknown endpoint '+r.a);
    if(!isNode(r.b))bad(r.bsp,'unknown endpoint '+r.b);
    if(r.kind==='flow')continue;
    if(r.kind==='potential'){r.potential=true;r.kind='response';}
    if(r.kind==='response'){
      if(!v.native)bad(r.value.sp,'expected a named scalar law');
      r.args=r.value.args.map(a=>formula(a,params,constants,bad));
    }
    if(r.offset)r.shift=quantity(r.offset);
    if(typeof v==='number'&&(!(v>0)||(r.kind==='resistance'&&!Number.isFinite(f(1/v)))))
      bad(r.value.sp,'a link requires a positive finite coefficient and representable gain');
  }
  for(const r of d.rows)if(r.kind==='solve'&&!byName.has(r.name))bad(r.sp,'unknown requested quantity '+r.name);
  // An ideal imposed transfer contributes opposite source terms. It
  // never anchors a potential or couples two adjacency components.
  for(const r of flows)for(const [node,sign] of [[r.a,-1],[r.b,1]]){
    if(byName.get(node).kind==='node')injections.push({node,via:r.name,sign,sp:r.sp});
  }
  const solved=queries.filter(x=>byName.get(x).kind!=='flow');
  const plan=planNetwork({nodes,links,injections,queries:solved});
  if(plan.unanchored.length){
    const free=plan.unanchored[0];
    const members=new Set(free);
    // Internal transfers cancel in the component sum. Convert each finite
    // f32 to integer units of the smallest binary32 subnormal before adding.
    if(vector){
      const sum=[0n,0n];
      let known=true;
      function include(v,sign){
        let x=v.native;
        if(x.k==='un'&&x.op==='-'){sign=-sign;x=x.a;}
        if(x.k!=='call'||x.f.name!=='vec2'||x.f.k!=='name'||![1,2].includes(x.args.length)){
          known=false;return;
        }
        for(let i=0;i<2;i++){
          let a=x.args[i]??x.args[0],s=sign;
          if(a.k==='un'&&a.op==='-'){s=-s;a=a.a;}
          if(!['int','float'].includes(a.k)||!Number.isFinite(f(a.v))){known=false;return;}
          sum[i]+=BigInt(s*f(a.v)*2**149);
        }
      }
      for(const t of injections)if(!t.via&&members.has(t.node))include(t.expr,1);
      for(const t of flows)if(members.has(t.a)!==members.has(t.b))include(t.expr,members.has(t.a)?-1:1);
      if(known&&sum.some(x=>x!==0n))bad(byName.get(free[0]).sp,
        'inconsistent net source in closed component: '+free.join(', '),'balance each component of the applied source and supply a reference');
    }
    const terms=injections.filter(i=>!i.via&&members.has(i.node)).map(i=>i.expr);
    for(const r of flows)if(members.has(r.a)!==members.has(r.b))
      terms.push(typeof r.expr==='number'&&members.has(r.a)?-r.expr:r.expr);
    if(terms.every(v=>typeof v==='number')&&terms.reduce((s,v)=>s+BigInt(v*2**149),0n)!==0n)
      bad(byName.get(free[0]).sp,'inconsistent net source in closed component: '+free.join(', '),
        'add a path to a fixed boundary or balance the sources and supply a reference');
    bad(byName.get(free[0]).sp,'underdetermined network component: '+free.join(', '),
      'provide a fixed boundary reachable from every unknown node');
  }
  // Bound expansion even if an adversarial graph is nearly complete.
  const boundaries=new Set(nodes.filter(n=>n.fixed).map(n=>n.name));
  const work=!solved.length?0:plan.components.flatMap(c=>c.steps).reduce((n,s)=>{
    const degree=s.neighbors.length,anchors=s.neighbors.filter(x=>boundaries.has(x)).length;
    return n+degree+(degree*(degree-1)-anchors*(anchors-1))/2;
  },0);
  if(work>16384)bad(d.nsp,'dense network exceeds the sparse expansion budget','split the model at known physical boundaries');
  return {vector,spatial,nodes,links,flows,injections,queries,params,reserved:constants,components:solved.length?plan.components:[]};
}

// Use immutable SSA-like scalar values while deriving the program. Literals
// are rounded at every operation, as on the f32 targets. No shader templates.
function generate(d,model,bad){
  const {name,nsp:sp,pub}=d;
  const {vector,spatial,nodes,links,flows,injections,queries,params,components}=model;
  const type=(name,at=sp)=>({k:'tname',name,sp:at}),block=body=>({k:'block',body,sp});
  const id=(name,at=sp)=>({k:'name',name,sp:at});
  const lit=v=>({k:'float',v,sp}),integer=v=>({k:'int',v,sp});
  const struct='Network_'+name;
  const advance=spatial?.meta.advance;
  const carries=advance?queries.filter(n=>spatial.history.has(n)).map(n=>n+'_carry'):[];
  const fields=['status','residual',...queries,...carries];
  const result={k:'struct',name:struct,nsp:sp,sp:d.sp,pub,attrs:{},
    fields:fields.map((name,i)=>({name,sp,tyx:type(i===0?'i32':i>1&&vector?'vec2':'f32')}))};
  if(spatial)result.fields.push(...spatial.fields);
  const program=[],used=new Set(),outputs=new Map(),liveCalls=new Set();
  const expression=x=>typeof x==='number'?lit(x):id(x);
  const pair=x=>vector&&x===0?{k:'call',f:id('vec2'),args:[lit(0)],sp}:expression(x);
  const bin=(op,a,b)=>({k:'bin',op,a:expression(a),b:expression(b),sp});
  const ret=(status,residual=0)=>({k:'return',sp,e:{k:'struct',name:id(struct),sp,
    fields:fields.map((name,i)=>({name,sp,value:i===0?(typeof status==='number'?integer(status):status):
      i===1?expression(residual):pair(status?0:outputs.get(name))})).concat(spatial?structuredClone(spatial.observed):[])}});
  const spatialLive=spatial&&components.some(g=>g.unknown.includes(spatial.meta.bodies[0]));
  if(spatialLive){
    for(const r of links)if(r.spatial)for(const p of r.spatial.reads)used.add(p);
    program.push(...spatial.prelude);
    for(const status of spatial.validations){
      const c={k:'bin',op:'!=',a:status,b:integer(0),sp};
      program.push({k:'if',sp,c,a:block([ret(structuredClone(status))]),b:null});
    }
  }
  let serial=0;
  const pairs=new Set(),temporaries=new Map();
  function save(e,paired=false){
    let key;
    do key='_wlNet'+(++serial);while(params.has(key)||model.reserved.has(key));
    if(paired)pairs.add(key);
    program.push({k:'let',name:key,nsp:e.sp,sp:e.sp,mut:false,e,tyx:type(paired?'vec2':'f32')});
    temporaries.set(key,program.at(-1));
    return key;
  }
  const constants=new Map(),validated=new Map();
  const num=v=>typeof v==='number';
  function math(op,a,b){
    if(num(a)&&num(b)){
      const r=f(op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:a/b);
      if(!Number.isFinite(r))bad(sp,'network coefficient or result overflows f32');
      return r;
    }
    if(a===0&&op==='+')return b;
    if(b===0&&(op==='+'||op==='-'))return a;
    if(a===1&&op==='*')return b;
    if(b===1&&(op==='*'||op==='/'))return a;
    const key=JSON.stringify([op,a,b]);
    if(!constants.has(key))constants.set(key,save(bin(op,a,b),pairs.has(a)||pairs.has(b)));
    return constants.get(key);
  }
  const add=(a,b)=>math('+',a,b),sub=(a,b)=>math('-',a,b),mul=(a,b)=>math('*',a,b),div=(a,b)=>math('/',a,b);
  const abs=x=>num(x)?Math.abs(x):save({k:'ifx',c:bin('<',x,0),a:{k:'un',op:'-',a:expression(x),sp},b:expression(x),sp});
  const max=(a,b)=>num(a)&&num(b)?Math.max(a,b):save({k:'ifx',c:bin('>',a,b),a:expression(a),b:expression(b),sp});
  const limit=3.4028234663852886e38;
  function requireValue(x,status=1,positive=false){
    if(num(x)){
      if(!Number.isFinite(x)||(positive&&!(x>0)))bad(sp,'network coefficient or pivot cannot be represented in f32');
      return x;
    }
    if(validated.has(x)&&(!positive||validated.get(x)))return x;
    const range=a=>({k:'bin',op:'&&',sp,a:{k:'bin',op:positive?'>':'>=',a,b:lit(positive?0:-limit),sp},
      b:{k:'bin',op:'<=',a,b:lit(limit),sp}});
    const lane=n=>({k:'member',a:id(x),sp,nsp:sp,name:n});
    const valid=pairs.has(x)?{k:'bin',op:'&&',sp,a:range(lane('x')),b:range(lane('y'))}:range(id(x));
    program.push({k:'if',sp,c:{k:'un',op:'!',a:valid,sp},a:block([ret(status)]),b:null});
    validated.set(x,positive);
    return x;
  }
  // Evaluate independently declared loads with compensated addition.
  // Do not reorder arithmetic inside an author's coefficient expression.
  const accumulate=terms=>sumTerms(terms,add,sub);
  function checkedProduct(x,y){
    const z=mul(x,y);
    if(x===0||y===0||z===x||z===y)return z;
    if(num(z)){
      if(z===0)bad(sp,'network product underflows f32');
      return z;
    }
    let lost=bin('==',z,0);
    for(const a of [x,y])if(!num(a))lost={k:'bin',op:'&&',a:lost,b:bin('!=',a,0),sp};
    program.push({k:'if',sp,c:lost,a:block([ret(3)]),b:null});
    return z;
  }
  function evalValue(v,at){
    if(num(v))return v;
    if(typeof v==='string'){
      used.add(v);return requireValue(v);
    }
    if(Array.isArray(v)){
      const a=evalValue(v[1],at),b=evalValue(v[2],at);
      if(v[0]==='/'&&!num(b))program.push({k:'if',sp:at,c:bin('==',b,0),a:block([ret(2)]),b:null});
      return requireValue(math(v[0],a,b),3);
    }
    liveCalls.add(v);
    for(const key of v.reads){used.add(key);if(params.get(key)==='f32')requireValue(key);}
    return requireValue(save(structuredClone(v.native),v.vector),v.vector||v.native.k==='member'?1:3);
  }

  const fixed=new Map(nodes.filter(n=>n.fixed).map(n=>[n.name,n]));
  const edgeMap=new Map(links.map(r=>[r.name,r]));
  const flowMap=new Map(flows.map(r=>[r.name,r]));
  const known=new Map();
  function read(r){
    if(!known.has(r))known.set(r,evalValue(r.expr,r.sp));
    return known.get(r);
  }
  function coefficient(edge){
    const v=requireValue(read(edge),2,!edge.allowZero);
    if(edge.allowZero)program.push({k:'if',sp,c:bin('<',v,0),a:block([ret(2)]),b:null});
    return v;
  }
  const directed=(a,b)=>a<b?a+'|'+b:b+'|'+a;
  const systems=[],helpers=[],responses=[];
  const nonlinear=links.some(l=>l.kind==='response');
  function lowerLaw(edge,args){
    const fn=structuredClone(edge.value.f),at=edge.value.sp;
    const guard={k:'bool',v:true,sp:at};
    responses.push({fn,guard,args:structuredClone(args),origin:edge});
    return guard;
  }
  let residual=0,stage,choice;
  const unresolved=[];
  for(const group of components){
    const {unknown,steps}=group;
    const internal=new Set(unknown);
    const edges=group.links.filter(x=>internal.size||queries.includes(x)).map(n=>edgeMap.get(n));
    const conditional=edges.some(edge=>edge.allowZero);
    const values=new Map(),gains=new Map(),physical=new Map(),bias=new Map();
    const terms=new Map(unknown.map(n=>[n,[]]));
    const inject=(n,x)=>{if(internal.has(n))terms.get(n).push(x);};
    const totals=()=>new Map(unknown.map(n=>[n,accumulate(terms.get(n))]));
    const join=(a,b,g,defer=false)=>{
      const key=directed(a,b);
      const joined=add(gains.get(key)??0,g);
      gains.set(key,defer?joined:requireValue(joined,3,!conditional));
    };
    for(const n of group.fixed)values.set(n,read(fixed.get(n)));
    for(const i of group.injections){
      const src=injections[i];
      inject(src.node,src.via?mul(src.sign,read(flowMap.get(src.via))):read(src));
    }
    const loads=totals();
    if(vector||edges.some(r=>r.kind==='response')){
      const system=emitResponses({name,sp,edges,group,loads,values,queries,program,outputs,coefficient,conditional,evalValue,requireValue,
        vector,pair,expression,lowerLaw,helpers,generate,bad,ret,number:systems.length});
      residual=max(residual,system.residual);
      systems.push({...group,links:edges.map(e=>e.name),...system.plan});
      continue;
    }
    // Solve for increments, not large absolute values. Storage enters
    // only the diagonal. All stored nodes already have a structural
    // edge to the environment, so the sparse pattern is unchanged.
    const evolving=advance&&conditional;
    const previous=new Map(),low=new Map(),storage=new Map(),corrections=new Map();
    const rounded=x=>{
      if(temporaries.has(x))temporaries.get(x).roundPotential=true;
      return x;
    };
    if(evolving){
      const dt=requireValue(advance.seconds,14,true);
      used.add(dt);
      for(const [n,v] of values){previous.set(n,v);values.set(n,0);}
      for(const n of unknown){
        const history=spatial.history.get(n);
        if(!history){previous.set(n,0);continue;}
        const prior=requireValue(save(history.previous),15);
        const carry=requireValue(save(history.carry),15);
        const coeff=requireValue(save(history.capacity),14,true);
        const gain=requireValue(div(coeff,dt),3,true);
        previous.set(n,prior);low.set(n,carry);storage.set(n,gain);
        join(n,spatial.meta.environment,gain);
      }
    }
    // Solve two right hand sides with the same factorization. With
    // state H + L and diagonal storage S the next state is
    // H + A^-1(P - K H) + A^-1(S L), A = K + S. Folding L into H
    // first would stop small stored charges decaying under a large
    // common load. Low words have homogeneous boundary conditions.
    const isolated=new Map();
    const tailTerms=evolving&&new Map(unknown.map(n=>[n,[]]));
    const tails=evolving&&new Map(group.fixed.map(n=>[n,0]));
    const roundAdd=(a,b)=>rounded(add(a,b)),roundSub=(a,b)=>rounded(sub(a,b));
    function twoSum(a,b){
      const hi=roundAdd(a,b),z=roundSub(hi,a);
      return [hi,roundAdd(roundSub(a,roundSub(hi,z)),roundSub(b,z))];
    }
    for(const edge of edges){
      const {name,a,b,kind}=edge;
      const v=coefficient(edge);
      const g=kind==='resistance'?requireValue(div(1,v),3,true):v;
      const offset=edge.offset?evalValue(edge.shift,edge.offset.sp):0;
      bias.set(name,offset);physical.set(name,g);
      if(!internal.size)continue;
      join(a,b,g);
      const shift=evolving?sub(offset,roundSub(previous.get(a),previous.get(b))):offset;
      if(shift!==0){
        const transfer=checkedProduct(g,shift);
        inject(a,transfer);inject(b,sub(0,transfer));
      }
    }
    // Isolated rows have no physical path for the correction to enter
    // another row. Mask before multiplication so S*L cannot overflow or
    // underflow just to be divided by S, including at very small dt.
    if(evolving)for(const [n,gain] of storage){
      const edgesAt=edges.filter(e=>e.a===n||e.b===n).map(e=>physical.get(e.name));
      const none=edgesAt.map(g=>bin('==',g,0)).reduce((a,b)=>a?{k:'bin',op:'&&',a,b,sp}:b,null);
      isolated.set(n,none);
      if(none){
        const word=save({k:'ifx',c:structuredClone(none),a:lit(0),b:expression(low.get(n)),sp});
        tailTerms.get(n).push(rounded(mul(gain,word)));
      }
    }
    // Eliminate one free potential. Star-mesh updates use only additions
    // of positive gains. There is no difference of near-equal pivots.
    const reverse=[],drops=new Map(),effective=totals();
    // All spatial bodies form one structural component. If every unknown
    // has positive storage, every pivot retains a positive edge to the
    // environment. A change to either history word affects only the RHS.
    const retained=d.retaining&&evolving;
    if(retained)choice=factorChoice({steps,unknown:internal,storage,gains,policy:d.attrs.factor_reuse});
    const factored=retained&&!choice.skip;
    if(factored)stage={start:program.length,roots:[...gains.values()].filter(v=>!num(v))};
    for(const {pivot,neighbors} of steps){
      const incident=neighbors.map(n=>gains.get(directed(pivot,n)));
      // A zero candidate removes only that edge. A zero pivot after
      // elimination means an actual component has lost its reference.
      const sum=requireValue(incident.reduce(add,0),3,!conditional);
      if(conditional&&!factored)program.push({k:'if',sp,c:bin('<=',sum,0),a:block([ret(11)]),b:null});
      const ratios=factored&&incident.map(g=>div(g,sum));
      const source=accumulate(terms.get(pivot));
      const tail=evolving?accumulate(tailTerms.get(pivot)):0;
      reverse.push({pivot,neighbors,incident,sum,source,tail});
      // Two free neighbors receive complementary shares. Form the smaller
      // directly and take the remainder to avoid creating or losing load.
      const split=source!==0&&neighbors.length===2&&neighbors.every(n=>internal.has(n));
      if(split){
        const [a,b]=incident;
        if(num(a)&&num(b)){
          const i=a<=b?0:1,part=mul(div(incident[i],sum),source);
          inject(neighbors[i],part);inject(neighbors[1-i],sub(source,part));
        }else{
          const small=save({k:'ifx',c:bin('<',a,b),a:expression(a),b:expression(b),sp});
          const part=mul(div(small,sum),source),rest=sub(source,part);
          for(let i=0;i<2;i++)inject(neighbors[i],save({k:'ifx',c:bin('<',a,b),
            a:expression(i?rest:part),b:expression(i?part:rest),sp}));
        }
      }
      for(let i=0;i<neighbors.length;i++){
        const a=neighbors[i];
        if(!split&&internal.has(a)&&source!==0)inject(a,mul(div(incident[i],sum),source));
        if(evolving&&internal.has(a)&&tail!==0)tailTerms.get(a).push(mul(div(incident[i],sum),tail));
        for(let j=i+1;j<neighbors.length;j++){
          const b=neighbors[j];
          if(!internal.has(a)&&!internal.has(b))continue;
          const ga=incident[i],gb=incident[j];
          // Select the precomputed quotient using the original operands,
          // never the rounded quotients. This preserves ties and signed zero.
          const high=ratios?save({k:'ifx',c:bin('>',ga,gb),a:expression(ratios[i]),b:expression(ratios[j]),sp}):max(ga,gb);
          const low=num(ga)&&num(gb)?Math.min(ga,gb):
            save({k:'ifx',c:bin('<',ga,gb),a:expression(ga),b:expression(gb),sp});
          // With nonnegative incident gains, high/sum <= 1. The product
          // cannot overflow. Underflow still needs its original check.
          const combined=ratios?mul(low,high):requireValue(mul(low,div(high,sum)),3,!conditional);
          if(conditional)program.push({k:'if',sp,c:{k:'bin',op:'&&',sp,a:bin('>',low,0),b:bin('==',combined,0)},
            a:block([ret(3)]),b:null});
          // At least one endpoint is a future pivot. An overflow in this
          // nonnegative sum must reach the checked sum of that pivot. Only
          // the retained positive-storage path has identical failure codes.
          join(a,b,combined,factored);
        }
      }
    }
    if(factored)stage.end=program.length;
    // A single reservoir supplies a natural zero. Recover differences
    // before adding it, even when the probe direction is reversed.
    const anchor=conditional&&group.fixed.length===1?values.get(group.fixed[0]):0;
    if(anchor!==0)values.set(group.fixed[0],0);
    for(let k=reverse.length-1;k>=0;k--){
      const {pivot,neighbors,incident,sum,source,tail}=reverse[k];
      if(evolving){
        // Both fixed increments are zero. Never subtract an unrelated
        // neighbour across a removed edge as a reference potential.
        const back=(rhs,solved)=>{
          const terms=[div(rhs,sum)];
          for(let j=0;j<neighbors.length;j++){
            const x=solved.get(neighbors[j]);
            if(x!==0)terms.push(mul(div(incident[j],sum),x));
          }
          return requireValue(accumulate(terms),3);
        };
        values.set(pivot,back(source,values));
        // A physically isolated row contains only S = capacity/dt.
        // Its low word is unchanged, exactly. Do not introduce a fictitious
        // flux by rounding (S * low) / S. Check the actual incident laws,
        // not whether tiny nonzero conductances disappear when added to S.
        let word=back(tail,tails);
        if(storage.has(pivot)){
          const none=isolated.get(pivot);
          word=none?save({k:'ifx',c:none,a:expression(low.get(pivot)),b:expression(word),sp}):low.get(pivot);
        }
        tails.set(pivot,word);
        continue;
      }
      // Express the weighted average relative to one neighbor to preserve
      // isothermal/equipotential states exactly, including zero-load leaves.
      const ref=values.get(neighbors[0]);
      let delta=div(source,sum);
      for(let j=1;j<neighbors.length;j++)
        delta=add(delta,mul(div(incident[j],sum),sub(values.get(neighbors[j]),ref)));
      values.set(pivot,requireValue(add(ref,delta),3));
      drops.set(directed(pivot,neighbors[0]),{pivot,delta});
    }
    const centered=anchor===0?null:new Map(values);
    for(const [n,v] of values){
      let potential=anchor===0?v:requireValue(add(anchor,v),3);
      if(evolving){
        const [base,lost]=twoSum(previous.get(n),v);
        const [hi,remainder]=twoSum(base,roundAdd(lost,tails.get(n)));
        potential=requireValue(hi,3);
        if(storage.has(n)){
          const carry=requireValue(remainder,3);
          corrections.set(n,carry);
          if(queries.includes(n))outputs.set(n+'_carry',carry);
        }
      }
      if(internal.has(n))rounded(potential);
      values.set(n,potential);outputs.set(n,potential);
    }
    const net=new Map(unknown.map(n=>[n,[]]));
    // Keep the two contributions separate through cancellation in
    // the physical balance, including the applied source.
    const extra=new Map(unknown.map(n=>[n,[]]));
    for(const [n,g] of storage){
      net.get(n).push(requireValue(rounded(mul(g,roundSub(values.get(n),previous.get(n)))),3));
      extra.get(n).push(requireValue(rounded(mul(g,roundSub(corrections.get(n),low.get(n)))),3));
    }
    for(const {name,a,b} of edges){
      // Use the recovered drop for queried flows, but independently
      // reconstruct the residual from the rounded absolute potentials.
      const gain=physical.get(name),shift=bias.get(name);
      const delta=sub(values.get(a),values.get(b));
      const current=requireValue(mul(gain,sub(delta,shift)),3);
      if(evolving){
        const tail=requireValue(rounded(mul(gain,roundSub(corrections.get(a)??0,corrections.get(b)??0))),3);
        if(internal.has(a))extra.get(a).push(tail);
        if(internal.has(b))extra.get(b).push(sub(0,tail));
        if(queries.includes(name))outputs.set(name,requireValue(roundAdd(current,tail),3));
        if(internal.has(a))net.get(a).push(current);
        if(internal.has(b))net.get(b).push(sub(0,current));
        continue;
      }
      const drop=drops.get(directed(a,b));
      if(queries.includes(name)&&drop){
        const d=drop.pivot===a?drop.delta:sub(0,drop.delta);
        outputs.set(name,requireValue(mul(gain,sub(d,shift)),3));
      }else if(centered&&queries.includes(name)){
        const d=sub(centered.get(a),centered.get(b));
        outputs.set(name,requireValue(mul(gain,sub(d,shift)),3));
      }else outputs.set(name,current);
      if(internal.has(a))net.get(a).push(current);
      if(internal.has(b))net.get(b).push(sub(0,current));
    }
    for(const n of unknown){
      const difference=requireValue(evolving?
        sumTerms([...net.get(n),sub(0,loads.get(n)),...extra.get(n)],roundAdd,roundSub):
        sub(accumulate(net.get(n)),loads.get(n)),3);
      const error=abs(difference);
      residual=max(residual,error);
      if(conditional){
        // A rounded absolute temperature may no longer represent the
        // conducted heat. Check the actual row, including unloaded cells.
        const flux=add(abs(loads.get(n)),accumulate([...net.get(n),...extra.get(n)].map(abs)));
        unresolved.push(bin('>',error,mul(Math.fround(Math.sqrt(2**-23)),flux)));
      }
      // A finite potential can lose the entire applied load at a large
      // common offset. Preserve the residual and refuse that solution.
      const load=evolving?loads.get(n):effective.get(n);
      if(load!==0&&error!==0){
        const magnitude=abs(load);
        if(num(error)&&num(magnitude)){
          if(error>=magnitude)bad(sp,'f32 cannot resolve the applied load at '+n,'express potentials relative to a nearer reference');
        }else{
          const lost=bin('>=',error,magnitude);
          unresolved.push(num(load)?lost:{k:'bin',op:'&&',a:bin('!=',load,0),b:lost,sp});
        }
      }
    }
    systems.push({...group,links:edges.map(e=>e.name),
      strategy:!steps.length?'direct':steps.length===1?'scalar balance':'sparse elimination',
      staticGains:[...physical.values()].every(num)});
  }
  for(const q of queries)if(flowMap.has(q))outputs.set(q,read(flowMap.get(q)));
  const trim=e=>num(e)||typeof e==='string'?e:Array.isArray(e)?e.map(trim):
    {expression:e.label};
  // Validate helper references in unused components too. No discarded
  // relation contributes executable instructions or runtime dependencies.
  const checked=[];
  if(spatial&&!spatialLive){
    // Selecting only a boundary may remove the entire spatial solve.
    // Validate each law's status contract in the same dead context as
    // its gain, without executing it or adding a relation cache.
    for(const e of spatial.validations)checked.push({...e,expectedStatus:true});
    for(const state of spatial.history.values())checked.push(...Object.values(state));
  }
  function inspect(v){
    if(typeof v!=='object')return;
    if(Array.isArray(v)){inspect(v[1]);inspect(v[2]);return;}
    if(liveCalls.has(v))return;
    checked.push({...structuredClone(v.native),expectedPair:v.vector});
  }
  for(const r of [...nodes,...links,...flows,...injections]){
    if(r.kind==='response'){
      if(!responses.some(x=>x.origin===r)){
        // Enforce the same contract for discarded components.
        const checkedArg=v=>Array.isArray(v)?{k:'bin',op:v[0],a:checkedArg(v[1]),b:checkedArg(v[2]),sp:r.sp}:
          typeof v==='object'?structuredClone(v.native):expression(v);
        const args=r.args.map(checkedArg);
        const guard=lowerLaw(r,args);
        checked.push({k:'ifx',c:guard,a:lit(0),b:lit(1),sp:r.sp});
        checked.push({k:'call',f:structuredClone(r.value.f),args:[pair(0),...args],expectedPair:vector&&!r.potential,sp:r.sp});
      }
    }else inspect(r.expr);
    inspect(r.shift);
  }
  const network={name,result:struct,inputs:d.params.map(p=>p.name),dependencies:[...used],queries,
    fixed:nodes.filter(r=>r.fixed).map(r=>({node:r.name,value:trim(r.expr)})),
    relations:[...links,...flows].map(r=>({name:r.name,from:r.a,to:r.b,law:r.potential?'potential':r.kind,value:trim(r.expr),offset:trim(r.shift??0)})),
    balances:nodes.filter(n=>!n.fixed).map(n=>({node:n.name,
      outgoing:[...links,...flows].filter(r=>r.a===n.name).map(r=>r.name),
      incoming:[...links,...flows].filter(r=>r.b===n.name).map(r=>r.name),
      injections:injections.filter(r=>!r.via&&r.node===n.name).map(r=>trim(r.expr))})),
    systems,generatedLocals:serial,constantResult:!program.length,
    semantics:{balance:'outgoing - incoming = sum(injections)',flow:'specified transfer',
      link:'gain * (from - to - offset)',resistance:'(from - to - offset) / resistance',
      assumptions:['steady scalar potential','positive finite conductances','consistent units supplied by author'],
      residual:'maximum absolute imbalance at solved unknowns in flow units'},
    status:{0:'finite solution; check absolute node residual',1:'nonfinite input',2:'invalid gain or zero divisor',3:'unsupported numerical range',4:'imbalance reaches or exceeds a nonzero net load'}};
  if(spatial){
    network.spatial=spatial.meta;
    network.status[13]='spatial relation unresolved at the supplied precision';
    if(advance){
      network.semantics.assumptions[0]='implicit time step, positive storage and finite initial state';
      network.semantics.balance='storage + outgoing - incoming = sum(injections)';
      network.semantics.storage='capacity * (next - previous) / seconds, including the carry of each state';
      network.status[14]='time step and storage capacity must both be finite and positive';
      network.status[15]='nonfinite previous state or correction';
      for(const row of network.balances)if(spatial.history.has(row.node))
        row.storage={...advance,property:row.node};
    }
    network.status[4]='loss of resolution in the physical balance';
    network.semantics.assumptions[1]='positive active gains; zero removes an inferred edge';
    Object.assign(network.status,{7:'invalid or unresolved geometry',8:'overlap or containment has no disjoint interface',
      9:'missing interface assumption',10:'invalid material or environment',11:'active component lacks a reference',12:'invalid author policy'});
  }
  if(nonlinear||vector){
    network.derivations=[];
    network.semantics.response='scalar @equation evaluated at (from - to - offset) before the declared parameters';
    if(links.some(r=>r.potential))network.semantics.potential='derivative of potential with respect to the signed difference';
    network.semantics.assumptions[1]='positive incremental gains, smooth strictly increasing response laws';
    if(spatial)network.semantics.assumptions[1]+=', zero gain allowed only for inferred links';
    network.status[2]='invalid parameter, law domain, gain or divisor';
    network.status[5]='nonlinear equilibrium unresolved';
    network.status[6]='response has a nonpositive or nonfinite tangent';
  }
  if(vector){
    network.dimension=2;
    network.semantics.assumptions=['steady paired variables','symmetric positive definite local tangents','consistent units supplied by author'];
    network.semantics.response='paired @equation of a vec2 difference with f32 material parameters';
    if(network.semantics.potential)network.semantics.potential='gradient with respect to both components of the signed difference';
    network.semantics.residual='largest absolute component of the imbalance over all solved unknowns';
    network.status[6]='nonfinite, nonsymmetric or nonpositive local tangent';
  }
  for(const c of unresolved)program.push({k:'if',sp,c,a:block([ret(4,residual)]),b:null});
  program.push(ret(0,residual));
  if(choice){
    const reuse=stage&&factorProgram({stage,program,helpers,ret,name,sp});
    network.factorReuse=reuse?{...choice,...reuse}:{...choice,skip:choice.skip??'unsupported factor subgraph'};
  }
  return [...helpers,result,{k:'fn',name,pub,attrs:{},sp:d.sp,nsp:sp,params:d.params,
    retx:type(struct),body:block(program),network,checked,checkedBindings:spatial&&!spatialLive?spatial.prelude:[],...(responses.length?{responses}:{})}];
}

export function lowerNetworks(decls,diags,owner){
  if(!decls.some(d=>d.k==='network'))return decls;
  const constants=new Map(decls.filter(d=>d.k==='const'&&['f32','vec2'].includes(d.tyx.name)).map(d=>[d.name,d]));
  constants.folded=new Map();
  function bad(sp,msg,help){
    diags.error('E0471',sp,msg,help);throw fail;
  }
  return decls.flatMap(d=>{
    if(d.k!=='network')return [d];
    try{
      inferBodies(d,owner,bad);
      const store=retention(d,decls,bad);
      const source=store?.source??d;
      const output=generate(source,describe(source,constants,bad),bad);
      return store?wrapRetained(output,store):output;
    }
    catch(e){if(e!==fail)throw e;return [];}
  });
}

// The full inspector and the local trace share the same checked equations.
export function networkNotation(net){
  const term=x=>{
    if(Array.isArray(x))return '('+term(x[1])+' '+x[0]+' '+term(x[2])+')';
    if(typeof x==='object')return x.expression;
    if(typeof x==='number'&&f(x)===x){
      const y=decimalF32(x);
      return y<0?'('+y+')':String(y);
    }
    return x;
  };
  const hidden=new Map((net.spatial?.candidates??[]).filter(c=>!c.probe).map(c=>[c.name,'q('+c.a+', '+c.b+')']));
  const field=k=>hidden.get(k)??k;
  const candidate=c=>field(c.name)+' : '+
    (c.boundary?'exposed area after contact':'spatial relation')+' ['+c.priority.join(' > ')+']';
  function relation(r){
    const d='('+r.from+' - '+r.to+(r.offset===0?'':' - '+term(r.offset))+')';
    const value=term(r.value);
    const expr=r.law==='flow'?value:r.law==='link'?value+' * '+d:r.law==='response'||r.law==='potential'?
      (r.law==='potential'?(net.dimension===2?'∇δ ':'∂₁ '):'')+value.replace('(', '('+d+(value.endsWith('()')?'':', ')):d+' / '+value;
    return field(r.name)+' = '+expr;
  }
  function balance(r){
    const lhs=(r.outgoing.map(field).join(' + ')||'0')+r.incoming.map(x=>' - '+field(x)).join('');
    const time=r.storage?'capacity('+r.node+') * ('+r.node+' - (previous('+r.node+') + carry('+r.node+'))) / '+r.storage.seconds+' + ':'';
    return '['+r.node+'] '+time+lhs+' = '+(r.injections.map(term).join(' + ')||'0');
  }
  return {term,field,candidate,relation,balance};
}

// Explain the physical relations, including pruned components, directly
// from the same checked metadata used by the program inspector.
export function explainNetwork(net){
  const {term,candidate,relation,balance}=networkNotation(net);
  const lines=['network '+net.module+'.'+net.name+'('+(net.retained?.inputs??net.inputs).join(', ')+')',
    '  '+net.semantics.assumptions.join(', ')];
  if(net.spatial){
    lines.push('  bodies '+net.spatial.bodies.join(', ')+' in '+net.spatial.environment+' via '+net.spatial.module);
    const roles=net.spatial.bodyInference;
    if(roles)lines.push('  inferred in parameter order from '+roles.type+' via '+roles.signatures.join(', '));
    if(net.spatial.advance){
      lines.push('  advance '+net.spatial.advance.seconds+' via backward Euler, state = high + carry');
      if(net.retained){
        const r=net.retained;
        lines.push('  retain '+r.bodies.join(', ')+' per module instance, commit on status == 0, reset via '+r.reset+'()',
          '  time step from '+r.clock+', replace via '+r.from+'(..., '+r.seedOrder.join(', ')+')',
          '  reuse solution only on bit-identical inputs including both state words');
        const reuse=net.factorReuse;
        if(reuse)lines.push('  factor reuse '+reuse.policy+' ('+reuse.updates+' pair updates, '+reuse.assembled+' gains): '+
          (reuse.skip?'skipped, '+reuse.skip:reuse.key));
        for(const [target,path] of Object.entries(r.publish))lines.push('  publish '+target+' = '+path+' on success');
      }
      for(const node of net.spatial.bodies)if(net.queries.includes(node))
        lines.push('  '+node+' : previous('+node+') + carry('+node+') -> '+node+' + '+node+'_carry');
    }
    for(const c of net.spatial.candidates)lines.push('  '+candidate(c));
  }
  for(const d of net.derivations??[]){
    lines.push('  '+d.law+'('+d.parameters.join(', ')+')'+(d.guard?' if '+d.guard:''));
    for(const line of d.steps??[])lines.push('    '+line);
  }
  for(const r of net.fixed)lines.push('  '+r.node+' = '+term(r.value));
  for(const r of net.relations)lines.push('  '+relation(r));
  for(const r of net.balances)lines.push('  '+balance(r));
  lines.push('  solve '+(net.retained?.queries??net.queries).join(', '),'  reads '+(net.dependencies.join(', ')||'no inputs'));
  for(const s of net.systems)lines.push('  '+s.strategy+' ['+s.outputs.join(', ')+']'+
    (s.steps.length?' via '+s.steps.map(x=>x.pivot).join(' -> '):'')+
    (s.anchoring?' (anchor check at '+s.anchoring+')':''));
  return lines.join('\n');
}
