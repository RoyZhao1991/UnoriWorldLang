// Derive a differentiable map and its physical domain from optical geometry.
// This pass consumes configured module literals and produces ordinary WL AST.
// All generated code is subject to the same type, effect and backend checks.
const f32=Math.fround;
const maxFloat=3.4028234663852886e38;
const fields=['front','back','receiver','ior','center','half'];
function geometry(d,constants,diags){
  const bad=(sp,msg,help)=>diags.error('E0464',sp,msg,help);
  if(d.model!=='slab')return bad(d.msp,'unknown optical model '+d.model,'use slab for a pair of parallel interfaces in air');
  if(Object.keys(d.attrs).length)return bad(d.sp,'optics derives its equation automatically, remove the attribute');
  const inputs={},spans={};
  // Resolve literal constants only. Never silently capture state, functions
  // or untyped expressions into the compile-time geometry.
  const literal=(e,type)=>e.k==='name'&&constants.get(e.name)?.tyx.name===type?constants.get(e.name).e:e;
  function scalar(e){
    e=literal(e,'f32');
    const neg=e.k==='un'&&e.op==='-';
    if(neg)e=literal(e.a,'f32');
    return e.k==='float'||e.k==='int'?f32(neg?-e.v:e.v):NaN;
  }
  for(const {name,value,sp} of d.parameters){
    if(!fields.includes(name))return bad(sp,'unknown slab parameter '+name,'expected '+fields.join(', '));
    if(Object.hasOwn(inputs,name))return bad(sp,'duplicate slab parameter '+name);
    spans[name]=value.sp;
    if(name==='center'||name==='half'){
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
  for(const key of fields)if(!Object.hasOwn(inputs,key))return bad(d.nsp,'missing slab parameter '+key);
  const {front,back,receiver,ior,center,half}=inputs;
  if(!(back>front&&Number.isFinite(f32(back-front))))
    return bad(spans.back,'back must follow front with positive finite thickness in f32');
  if(!(receiver>back&&Number.isFinite(f32(receiver-back))))
    return bad(spans.receiver,'receiver must follow back with a positive finite gap in f32');
  if(!(ior>0&&f32(ior*ior)>0&&Number.isFinite(f32(ior*ior))))
    return bad(spans.ior,'ior and its square must be positive and finite in f32');
  if(!half.every((h,j)=>f32(center[j]-h)<center[j]&&center[j]<f32(center[j]+h)&&Number.isFinite(f32(Math.abs(center[j])+h))))
    return bad(spans.half,'half must define a finite, nonempty aperture on both axes in f32');
  return inputs;
}

function slab(d,inputs){
  const {name,nsp:sp,pub}=d;
  const {front,back,receiver,ior,center,half}=inputs;
  const n2=ior*ior;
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
  const local=(name,e)=>({k:'let',name,nsp:sp,mut:false,e,sp});
  const ret=e=>({k:'return',e,sp});
  const unless=(c,e)=>({k:'if',c:{k:'un',op:'!',a:c,sp},a:block([ret(e)]),b:null,sp});
  const funcs=[];
  function emit(suffix,result,...body){
    const params=[{name:'p',tyx:type('vec2'),sp},{name:'d',tyx:type('vec3'),sp}];
    funcs.push({k:'fn',name:name+suffix,nsp:sp,sp:d.sp,attrs:suffix?{}:{equation:true},pub,
      params,retx:type(result),body:block(body)});
  }
  const helper=suffix=>call(name+suffix,id('p'),id('d'));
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
    return inputs?slab(d,inputs):[];
  });
}
