// Offline analysis backend for the smooth mathematical model of @equation.
// Compile the already checked value + derivative program once. Scalarize
// vector operations into the SAME tape for points and interval boxes.
// This is intentionally separate from both f32 execution and its error.
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {check} from './check.mjs';
import {Diags} from './diag.mjs';
import {lowerEquation,buildEquation} from './equation-execution.mjs';
import {add,sub,mul,div,root,trig,neg,pad,mid} from './equation-bounds.mjs';
import {compileMap} from './equation-isolation.mjs';

const ops={
  '+':[(x,y)=>x+y,add],'-':[(x,y)=>x-y,sub],'*':[(x,y)=>x*y,mul],'/':[(x,y)=>x/y,div],
  neg:[x=>-x,x=>neg(x)],sqrt:[Math.sqrt,root],
  sin:[Math.sin,x=>trig(x)[0]],cos:[Math.cos,x=>trig(x)[1]]
};
const fail=reason=>{throw new TypeError(reason);};
const size=t=>({f32:1,vec2:2,vec3:3,vec4:4})[t];
export function equationModel(entry,name,parameters=[],readFile=p=>readFileSync(p,'utf8')){
  const prog=check(resolve(entry),readFile,new Diags());
  const matches=prog.fns.filter(f=>f.decl?.equation&&(name===f.name||name===f.mod.name+'.'+f.name));
  if(matches.length!==1)fail('Expected one @equation named '+name);
  return modelFromEquation(matches[0],parameters);
}
export function modelFromEquation(fn,parameters=[]){
  const {jet,n}=fn.decl.equation;
  if(n!==2)fail('Isolation requires a vec2 equation');
  if(jet.body.body.some(s=>s.k==='if')||jet.params.some(p=>p.tyx.name==='bool'))
    fail('bounded inverse maps do not support conditional equation branches or bool parameters');
  if(!Array.isArray(parameters)||parameters.length!==jet.params.length-1)fail('Expected '+(jet.params.length-1)+' parameters');
  const vars=new Map([['_p0',[0,1]]]),point=[0,0],box=[null,null],steps=[],constants=new Map();
  const slots=[],parametersAt=[];
  function constant(x,literal=true){
    if(!Number.isFinite(x))fail('Expected a finite parameter or literal');
    if(literal&&constants.has(x))return constants.get(x);
    const id=point.length;
    if(literal)constants.set(x,id);
    slots.push(id);point.push(x);box.push(pad(x));
    return id;
  }
  for(const [i,x] of parameters.entries()){
    const p=jet.params[i+1],t=p.tyx.name,v=t==='f32'?[x]:x;
    if(!Array.isArray(v)||v.length!==size(t))fail('Parameter '+(i+1)+' expects '+t);
    // Equal parameter values may diverge after a state change. Never
    // intern them with each other or with an equal source literal.
    const indices=v.map(x=>constant(x,false));
    vars.set(p.name,indices);parametersAt.push(indices);
  }
  function issue(op,a,b){
    if(!Object.hasOwn(ops,op))fail('No interval bound for '+op);
    const out=point.length;
    point.push(0);box.push(null);
    steps.push({op,out,a,b,scalar:ops[op][0],interval:ops[op][1]});
    return out;
  }
  const dot=(x,y)=>x.map((v,i)=>issue('*',v,y[i])).reduce((a,b)=>issue('+',a,b));
  function expression(e){
    if(e.k==='float')return [constant(e.v)];
    if(e.k==='name')return vars.get(e.name)??fail('Unbound equation variable');
    if(e.k==='member'){
      const v=expression(e.a);
      return e.swz.map(i=>v[i]);
    }
    if(e.k==='un'&&e.op==='-')return expression(e.a).map(x=>issue('neg',x));
    if(e.k==='bin'){
      const x=expression(e.a),y=expression(e.b);
      return Array.from({length:Math.max(x.length,y.length)},(_,i)=>issue(e.op,x[i%x.length],y[i%y.length]));
    }
    if(e.k!=='call')fail('Unexpected generated equation operation '+e.k);
    const args=e.args.map(expression),[x,y]=args,op=e.f.name;
    if(e.call.k==='ctor'){
      const a=args.flat();
      return a.length===1?Array(size(e.ty.name)).fill(a[0]):a;
    }
    if(op==='dot')return [dot(x,y)];
    if(op==='cross')return [0,1,2].map(i=>{
      const j=(i+1)%3,k=(i+2)%3;
      return issue('-',issue('*',x[j],y[k]),issue('*',x[k],y[j]));
    });
    if(op==='length'||op==='normalize'){
      const length=issue('sqrt',dot(x,x));
      return op==='length'?[length]:x.map(v=>issue('/',v,length));
    }
    return x.map(v=>issue(op,v));
  }
  const body=jet.body.body;
  for(const s of body.slice(0,-1)){
    if(s.k!=='let'||s.mut||!s.e)fail('expected a straight-line equation for an interval bound');
    vars.set(s.name,expression(s.e));
  }
  const {value,dx,dy}=Object.fromEntries(body.at(-1).e.fields.map(f=>[f.name,expression(f.value)]));
  const out=[...value,dx[0],dy[0],dx[1],dy[1]];
  // Include instructions with a domain check even if their scalar
  // result is unused. Only entirely unread components can be ignored.
  const reads=new Set(out);
  for(const k of steps){reads.add(k.a);if(k.b!==undefined)reads.add(k.b);}
  const dependencies=parametersAt.map(p=>p.map(i=>reads.has(i)));
  const source=lowerEquation(steps,slots,out);
  const values=point.slice();
  return {
    operations:steps.length,
    ...buildEquation(source,values),
    execution:{source,values,parametersAt,dependencies},
    eval(u,v){
      point[0]=u;point[1]=v;
      for(const k of steps)point[k.out]=k.scalar(point[k.a],point[k.b]);
      return out.map(i=>point[i]);
    },
    imageSlow([u,U,v,V]){
      box[0]=pad(u,U);box[1]=pad(v,V);
      for(const k of steps)box[k.out]=k.interval(box[k.a],box[k.b]);
      const [X,Y,...J]=out.map(i=>box[i]);
      return {X,Y,J};
    }
  };
}

// The numerical representative can only be accepted in the same injective
// region. The actual existence/count evidence is the isolating box, not
// the residual of this point.
function representative(model,p,{box,H,orientation}){
  let x=mid(box.slice(0,2)),y=mid(box.slice(2));
  for(let i=0;i<12;i++){
    const [a,b,xx,xy,yx,yy]=model.eval(x,y);
    const u=a-p[0],v=b-p[1],det=xx*yy-xy*yx;
    if(!Number.isFinite(det)||orientation*det<=0)break;
    const dx=(yy*u-xy*v)/det,dy=(xx*v-yx*u)/det;
    if(Math.max(Math.abs(u),Math.abs(v),Math.abs(dx),Math.abs(dy))<=1e-11)
      return {point:[x,y],det,steps:i+1};
    x-=dx;y-=dy;
    if(!(x>=H[0]&&x<=H[1]&&y>=H[2]&&y<=H[3]))break;
  }
  return null;
}
export function isolateModel(model,domain,partition={nx:8,ny:8,bins:16}){
  const map=compileMap({...model,domain},partition);
  function solve(target=[0,0],options={}){
    const result=map.query(target,[],options);
    const unresolved=result.uncertain.slice();
    const roots=result.roots.map(r=>{
      const sample=representative(model,target,r);
      if(!sample)unresolved.push('refinement');
      return {box:r.box,orientation:r.orientation,...sample};
    });
    return {status:unresolved.length?'unresolved':'isolated',roots,unresolved,cost:result.cost};
  }
  return {solve,stats:map.stats};
}
