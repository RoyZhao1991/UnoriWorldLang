// Derive a differentiable map and its physical domain from optical geometry.
// This pass consumes configured module literals and produces ordinary WL AST.
// All generated code is subject to the same type, effect and backend checks.
const f32=Math.fround;
const maxFloat=3.4028234663852886e38;
const fields=['front','back','receiver','ior','center','half'];
function geometry(d,constants,diags){
  const bad=(sp,msg,help)=>diags.error('E0464',sp,msg,help);
  const dynamic=d.model==='exit_field';
  if(!dynamic&&d.model!=='slab')return bad(d.msp,'unknown optical model '+d.model,'use slab or exit_field');
  const required=dynamic?[...fields,'slope','beam']:fields;
  const allowed=dynamic?[...required,'axial']:fields;
  if(Object.keys(d.attrs).length)return bad(d.sp,'optics derives its equation automatically, remove the attribute');
  const inputs={},spans={};
  // Resolve literal constants only. Never silently capture state, functions
  // or untyped expressions into the compile-time geometry.
  const literal=(e,type)=>e.k==='name'&&constants.get(e.name)?.tyx.name===type?constants.get(e.name).e:e;
  function scalar(e){
    e=literal(e,'f32');
    const neg=e.k==='un'&&e.op==='-';
    if(neg)e=literal(e.a,'f32');
    if(e.k!=='float'&&e.k!=='int')return NaN;
    // Equation inference retains source precision for the bounded and
    // compensated backends. Still reject geometry that collapses in f32.
    const x=neg?-e.v:e.v;
    return dynamic&&Number.isFinite(f32(x))?x:f32(x);
  }
  for(const {name,value,sp} of d.parameters){
    if(!allowed.includes(name))return bad(sp,'unknown '+d.model+' parameter '+name,'expected '+allowed.join(', '));
    if(Object.hasOwn(inputs,name))return bad(sp,'duplicate '+d.model+' parameter '+name);
    spans[name]=value.sp;
    if(name==='beam'||name==='slope'){
      if(value.k==='name')inputs[name]=value.name;
      else if(value.k==='member'&&value.a.k==='name')inputs[name]=value.a.name+'.'+value.name;
      else return bad(value.sp,name+' needs a function name');
    }else if(name==='center'||name==='half'){
      const v=literal(value,'vec2');
      const args=v.k==='call'&&v.f.k==='name'&&v.f.name==='vec2'?v.args.map(scalar):[];
      if(![1,2].includes(args.length)||!args.every(Number.isFinite))
        return bad(value.sp,name+' needs a finite vec2 literal or literal constant');
      inputs[name]=[args[0],args.at(-1)];
    }else{
      const x=scalar(value);
      if(!Number.isFinite(x))return bad(value.sp,name+' needs a finite scalar literal or f32 literal constant');
      inputs[name]=x;
    }
  }
  for(const key of required)if(!Object.hasOwn(inputs,key))return bad(d.nsp,'missing '+d.model+' parameter '+key);
  if('axial' in inputs&&!(f32(inputs.axial)>0&&inputs.axial<=1&&Number.isFinite(f32((inputs.receiver-inputs.back)/inputs.axial))))
    return bad(spans.axial,'axial needs a constant positive z cosine at most one with finite projection distance');
  const {front,back,receiver,ior,center,half}=inputs;
  if(!(f32(back)>f32(front)&&Number.isFinite(f32(back-front))))
    return bad(spans.back,'back must follow front with positive finite thickness in f32');
  if(!(f32(receiver)>f32(back)&&Number.isFinite(f32(receiver-back))))
    return bad(spans.receiver,'receiver must follow back with a positive finite gap in f32');
  if(!(ior>0&&f32(ior*ior)>0&&Number.isFinite(f32(ior*ior))))
    return bad(spans.ior,'ior and its square must be positive and finite in f32');
  if(!half.every((h,j)=>f32(center[j]-h)<f32(center[j])&&f32(center[j])<f32(center[j]+h)&&Number.isFinite(f32(Math.abs(center[j])+h))))
    return bad(spans.half,'half must define a finite, nonempty aperture on both axes in f32');
  return inputs;
}

function builder(d,signature){
  const {name,nsp:sp,pub}=d;
  const type=name=>({k:'tname',name,sp});
  const block=body=>({k:'block',body,sp});
  const id=name=>({k:'name',name,sp});
  const member=(a,name)=>({k:'member',a,name,nsp:sp,sp});
  const num=v=>({k:'float',v,sp}),int=v=>({k:'int',v,sp});
  const bin=(op,a,b)=>({k:'bin',op,a,b,sp});
  const mul=(a,b)=>bin('*',a,b),div=(a,b)=>bin('/',a,b);
  const add=(a,b)=>bin('+',a,b),sub=(a,b)=>bin('-',a,b);
  const and=(a,b)=>bin('&&',a,b);
  const call=(name,...args)=>({k:'call',f:id(name),args,sp});
  const local=(name,e,kind)=>({k:'let',name,nsp:sp,mut:false,e,sp,tyx:kind?type(kind):null});
  const ret=e=>({k:'return',e,sp});
  const unless=(c,e)=>({k:'if',c:{k:'un',op:'!',a:c,sp},a:block([ret(e)]),b:null,sp});
  const funcs=[];
  function emit(suffix,result,...body){
    const params=Object.entries(signature).map(([name,t])=>({name,tyx:type(t),sp}));
    funcs.push({k:'fn',name:name+suffix,nsp:sp,sp:d.sp,attrs:suffix?{}:{equation:true},pub,
      params,retx:type(result),body:block(body)});
  }
  const helper=suffix=>call(name+suffix,...Object.keys(signature).map(id));
  return {id,member,num,int,bin,mul,div,add,sub,and,call,local,ret,unless,funcs,emit,helper};
}

function slab(d,inputs){
  const {name}=d;
  const {front,back,receiver,ior,center,half}=inputs;
  const n2=ior*ior;
  const {id,member,num,int,bin,mul,div,add,sub,and,call,local,ret,unless,funcs,emit,helper}=builder(d,{p:'vec2',d:'vec3'});
  const z=()=>member(id('d'),'z'),xy=()=>member(id('d'),'xy');
  // For unnormalised d, transverse optical momentum stays d.xy. In
  // glass, longitudinal momentum K satisfies K² = n² dz² + (n²-1)|dxy|².
  // Parallel interfaces restore d at exit. Every valid map is a translation.
  const radial=()=>call('dot',xy(),xy());
  const axial=()=>mul(num(n2),mul(z(),z()));
  const k2=()=>add(axial(),mul(num(n2-1),radial()));
  const glass=(k=k2())=>mul(div(xy(),call('sqrt',k)),num(back-front));
  const air=()=>mul(div(xy(),z()),num(receiver-back));
  emit('','vec2',ret(add(add(id('p'),glass()),air())));
  emit('_exit','vec2',ret(sub(id('p'),air())));
  emit('_entry','vec2',ret(sub(helper('_exit'),glass())));

  // Reject both contacts with an edge. At a critical or numerically
  // ambiguous angle there is no reliable crossing of the back face.
  const within=v=>['x','y'].map((axis,j)=>{
    const x=()=>member(id(v),axis);
    return and(bin('>',x(),num(f32(center[j]-half[j]))),bin('<',x(),num(f32(center[j]+half[j]))));
  }).reduce(and);
  const scale=n2>=1?id('k2'):add(axial(),mul(num(1-n2),radial()));
  emit('_status','i32',
    unless(and(bin('>',z(),num(0)),bin('<=',call('dot',id('d'),id('d')),num(maxFloat))),int(1)),
    local('k2',k2()),
    unless(and(bin('>',id('k2'),mul(num(8*2**-23),scale)),bin('<=',id('k2'),num(maxFloat))),int(2)),
    local('outPoint',helper('_exit')),unless(within('outPoint'),int(3)),
    local('inPoint',sub(id('outPoint'),glass(id('k2')))),unless(within('inPoint'),int(4)),ret(int(0)));
  emit('_valid','bool',ret(bin('==',helper('_status'),int(0))));

  // Reciprocal Fresnel coefficients at the two faces. The incident beam
  // is unpolarised. The two transmitted polarizations stay distinct.
  const square=v=>mul(id(v),id(v));
  // Use 4r/(1+r)^2 with the smaller admittance in the numerator.
  // Subtracting reflectance from 1 erases weak grazing transmission.
  const ratio=x=>div(call('min',x(),id('k')),call('max',x(),id('k')));
  const power=r=>call('min',num(1),div(mul(num(4),id(r)),mul(add(num(1),id(r)),add(num(1),id(r)))));
  emit('_transmission','f32',unless(helper('_valid'),num(0)),
    local('k',call('sqrt',k2())),local('rs',ratio(z)),local('rp',ratio(()=>mul(num(n2),z()))),
    local('ts',power('rs')),local('tp',power('rp')),
    ret(mul(num(.5),add(square('ts'),square('tp')))));
  funcs[0].opticalModel={name,model:d.model,inputs,parameters:{p:'vec2',d:'vec3'},
    functions:funcs.map(f=>f.name),strategy:'analytic',
    forward:{from:'front',to:'receiver',fn:name},
    inverse:{from:'receiver',entry:name+'_entry',exit:name+'_exit',check:name+'_status'},
    laws:['Snell refraction','polarization-resolved Fresnel transmission'],
    assumptions:['parallel z planes in air','positive z propagation','open rectangular aperture',
      'direct unpolarized transmission without absorption, internal bounces or occlusion'],
    status:{0:'valid',1:'invalid direction',2:'total reflection or unresolved critical angle',3:'outside exit',4:'outside entry'}};
  return funcs;
}

export function lowerOpticalModels(decls,diags){
  if(!decls.some(d=>d.k==='optics'))return decls;
  const constants=new Map(decls.filter(d=>d.k==='const').map(d=>[d.name,d]));
  return decls.flatMap(d=>{
    if(d.k!=='optics')return [d];
    const inputs=geometry(d,constants,diags);
    return inputs?(d.model==='slab'?slab:exitField)(d,inputs):[];
  });
}

// A planar carrier with a varying *normal*, not a displaced intersection.
// The unknown is the local exit point. Normalization cancels in the
// momentum jump, so the field contributes only the two slopes.
function exitField(d,inputs){
  const {front,back,receiver,ior,center,half,axial}=inputs;
  const gap=receiver-back,n2=ior*ior,k=n2-1;
  // Split off a constant flat translation only when it is no longer
  // than the receiver gap. A grazing reference amplifies cancellation.
  const split=axial!==undefined&&1-axial*axial<=axial*axial;
  const sp=d.nsp;
  // Avoid capturing an imported function's module alias.
  let prefix='_';
  while([inputs.beam,inputs.slope].some(s=>s.startsWith(prefix)))prefix+='_';
  const {id,member,num,int,bin,mul,div,add,sub,and,call,local,ret,unless,funcs,emit,helper}=
    builder(d,{[prefix+'q']:'vec2',[prefix+'t']:'f32'});
  const get=name=>id(prefix+name);
  const component=(v,c)=>member(get(v),c);
  const field=(name,...args)=>{
    const f=structuredClone(d.parameters.find(p=>p.name===name).value);
    return {k:'call',f,args,sp:f.sp};
  };
  const scalar2=(a,b)=>add(mul(component(a,'x'),component(b,'x')),mul(component(a,'y'),component(b,'y')));
  const square=v=>mul(get(v),get(v));
  const neg=a=>({k:'un',op:'-',a,sp});
  const finite=x=>bin('<=',call('abs',x),num(maxFloat));
  const within=v=>and(...['x','y'].map((c,i)=>bin('<',call('abs',component(v,c)),num(half[i]))));
  const tolerance=16*2**-23;
  // Build the smooth map and the guarded status from the same operations.
  // The map is intentionally not clipped: a discontinuous expression
  // cannot be differentiated at the aperture or the critical angle.
  function derive(guarded){
    const body=[];
    const bind=(v,e,t)=>body.push(local(prefix+v,e,t));
    const require=(condition,code)=>{if(guarded)body.push(unless(condition,int(code)));};
    bind('light',field('beam',get('t')),'vec2');
    bind('transverse',scalar2('light','light'));
    bind('flat2',sub(num(1),get('transverse')));
    require(bin('>',get('flat2'),num(tolerance)),1);
    if(axial!==undefined)require(bin('<=',call('abs',sub(get('flat2'),num(axial*axial))),num(tolerance*axial*axial)),1);
    bind('inside2',sub(num(n2),get('transverse')));
    require(bin('>',get('inside2'),num(n2*tolerance)),2);
    bind('inside',call('sqrt',get('inside2')));
    bind('flat',call('sqrt',get('flat2')));
    if(guarded){
      require(within('q'),3);
      bind('entry',sub(get('q'),mul(div(get('light'),get('inside')),num(back-front))));
      require(within('entry'),4);
    }
    bind('slope',field('slope',get('q'),get('t')),'vec2');
    bind('tilt',scalar2('light','slope'));
    bind('slope2',scalar2('slope','slope'));
    bind('d',add(get('inside'),get('tilt')));
    bind('n',add(num(1),get('slope2')));
    require(and(finite(get('n')),bin('>',get('d'),mul(num(tolerance),add(get('inside'),call('abs',get('tilt')))))),5);
    // |(light,inside)+beta*(sx,sy,1)|^2 = 1. Only the positive
    // outgoing normal momentum branch can transmit through this face.
    bind('disc',sub(square('d'),mul(num(k),get('n'))));
    require(and(finite(get('disc')),bin('>',get('disc'),mul(num(tolerance),square('d')))),6);
    bind('beta',div(neg(num(k)),add(get('d'),call('sqrt',get('disc')))));
    bind('forward',add(get('inside'),get('beta')));
    require(bin('>',get('forward'),mul(num(tolerance),get('inside'))),7);
    // Subtract the *flat* quadratic at beta and beta0. Unlike dividing
    // by d + sqrt(disc) + n*beta0, this denominator is positive for all
    // forward rays, even when beta0 coincides with the other tilted root.
    const change=add(mul(get('beta'),get('slope2')),mul(num(2),get('tilt')));
    bind('delta',div(mul(neg(get('beta')),change),add(get('forward'),get('flat'))));
    bind('reach',div(num(gap),add(get('flat'),get('delta'))));
    function coordinate(c){
      const bend=mul(get('beta'),component('slope',c));
      const direction=split?sub(bend,mul(div(component('light',c),get('flat')),get('delta'))):
        add(component('light',c),bend);
      return add(component('q',c),mul(get('reach'),direction));
    }
    const localHit=call('vec2',coordinate('x'),coordinate('y'));
    const shifted=split?add(localHit,mul(num(gap/axial),get('light'))):localHit;
    const point=add(shifted,call('vec2',...center.map(num)));
    if(guarded){
      bind('point',point);
      require(and(finite(component('point','x')),finite(component('point','y'))),7);
      body.push(ret(int(0)));
    }else body.push(ret(point));
    return body;
  }
  emit('','vec2',...derive(false));
  emit('_status','i32',...derive(true));
  emit('_valid','bool',ret(bin('==',helper('_status'),int(0))));
  // A forward ray can be valid at a caustic even when the local inverse
  // is not. Keep candidate checks out of both the smooth map and the gate.
  const branch=builder(d,{[prefix+'q']:'vec2',[prefix+'target']:'vec2',[prefix+'t']:'f32',[prefix+'tolerance']:'f32'});
  const determinant=sub(mul(component('dx','x'),component('dy','y')),
    mul(component('dx','y'),component('dy','x')));
  const scale=call('max',scalar2('dx','dx'),scalar2('dy','dy'));
  branch.emit('_branch_status','i32',
    local(prefix+'code',helper('_status')),
    unless(bin('==',get('code'),int(0)),get('code')),
    local(prefix+'jet',helper('_eval')),
    local(prefix+'dx',component('jet','dx')),local(prefix+'dy',component('jet','dy')),
    local(prefix+'det',determinant),
    unless(and(finite(get('det')),bin('>',call('abs',get('det')),mul(num(tolerance),scale))),int(8)),
    unless(and(finite(get('tolerance')),bin('>',get('tolerance'),num(0))),int(9)),
    local(prefix+'error',sub(component('jet','value'),get('target'))),
    unless(and(...['x','y'].map(c=>bin('<=',call('abs',component('error',c)),get('tolerance')))),int(9)),
    ret(int(0)));
  funcs.push(...branch.funcs);
  const {name}=d;
  funcs[0].opticalModel={name,model:d.model,inputs,parameters:{q:'vec2',t:'f32'},
    functions:funcs.map(f=>f.name),strategy:'analytic projection',
    forward:{from:'local exit',to:'receiver',fn:name,reference:split?'flat axial':'direct'},
    inverse:{from:'receiver',strategy:'bounded search',check:name+'_branch_status',clipped:false,coverage:'not certified'},
    laws:['Snell refraction','forward differentiation'],
    assumptions:['parallel planes in air','unit directional illumination along positive z',
      'local normal proportional to (slope.x,slope.y,1), without displacement',
      'open rectangular aperture','one transmission pair without bounces or occlusion',
      ...(axial===undefined?[]:['fixed positive axial cosine'])],
    status:{0:'valid',1:'invalid beam or axial constraint',2:'critical or reflected at entry',
      3:'outside exit',4:'outside entry',5:'invalid or back-facing normal',
      6:'critical, unresolved or reflected at exit',7:'unreachable or nonfinite receiver',
      8:'singular or ill-conditioned local inverse',9:'invalid tolerance or excessive target residual'}};
  return funcs;
}
