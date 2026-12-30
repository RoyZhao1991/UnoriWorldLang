import {declareInput} from './input-controls.mjs';
// Metadata belongs to a typed state. Keyboard actions lower to ordinary WL
// handlers and follow the same write checks, dispatch order and edge logic.
// There is no controller or page-specific code in the generated program.
const display=code=>({ArrowUp:'↑',ArrowDown:'↓',ArrowRight:'→',ArrowLeft:'←',
  Minus:'-',Equal:'=',Comma:',',Period:'.',Slash:'/',BracketLeft:'[',BracketRight:']'})[code]
  ??code.replace(/^(Key|Digit)(?=\w$)/,'');
export function domainHint(d,field){
  if(!d)return;
  if(d.control&&(field==='label'||field==='unit'))return typeof d.control[field]==='string'?d.control[field]:undefined;
  if(field==='keys'&&d.keys.length)return d.keys.map(display).join('');
  if(field==='reset'&&d.reset)return display(d.reset);
  if(field==='label')return d.choices;
}

// A declared limit is a scalar literal. It says nothing about the current
// contents of a writable cell or a raw host port. Only the port declaration
// contributes input data here, never the later presentation's local bounds.
export const scalarField=field=>field==='initial'||field==='min'||field==='max'||field==='step'||field==='count';
export function domainScalar(decl,field){
  const d=decl?.domain,control=decl?.control?.value;
  if(!d)return;
  if(field==='count')return (d.choices??control?.choices)?.length;
  const value=field==='initial'?d.initial:(d.range??control)?.[field];
  if(typeof value==='boolean')return value;
  if(!Number.isFinite(value))return;
  return decl.e.ty?.name==='f32'?Math.fround(value):value;
}
export function domainText(part,sym,cur,error){
  const e=part.e,d=sym?.decl?.domain??sym?.decl?.inputHints;
  if(!d||e?.k!=='member'||part.labels)return false;
  if(!['keys','label','reset'].includes(e.name)&&!(d.control&&e.name==='unit'))return false;
  if(part.precision)error('E0481',e.nsp,'decimal precision requires a numeric value');
  const fail=what=>error('E0481',e.nsp,'state '+sym.name+' has no '+what);
  if(d.control){
    const hint=domainHint(d,e.name);
    if(hint===undefined){error('E0481',e.nsp,'input '+sym.name+' has no '+e.name);return true;}
    part.lit=hint;delete part.e;
  }else if(e.name==='label'){
    if(!d.choices){fail('@choices');return true;}
    part.e=e.a;
    if(sym.ty.name==='bool')part.labels=[d.choices[1],d.choices[0]];
    else part.options=d.choices;
  }else if(e.name==='keys'||e.name==='reset'){
    const hint=domainHint(d,e.name);
    if(!hint){fail('@'+e.name);return true;}
    part.lit=hint;delete part.e;
  }
  (cur.hints??=[]).push({state:sym,sp:e.sp});
  return true;
}
// The widest adjacent f32 gap inside [min,max] ends at the larger
// absolute endpoint. Exactly half that gap can round back to an even
// significand in the interior even when both boundary probes advance.
function halfGap(min,max){
  const x=Math.max(Math.abs(min),Math.abs(max));
  const cell=new Float32Array([x]);
  new Uint32Array(cell.buffer)[0]--;
  return (x-cell[0])/2;
}
export function declareDomains(order,states,constant,error,labelsOf){
  const owned=new Map(),used=new Map(),out=[];
  for(const m of order)for(const d of m.decls)
    if(d.k==='on'&&d.name==='key'&&d.sub==='down')used.set(d.arg,d.nsp);
  for(const s of states){
    const d=s.decl,a=d.domainAttrs;
    if(d.control){
      const dom=declareInput(s,constant(d.e,s),error);
      if(dom)out.push({module:s.mod.name,name:s.name,type:s.ty.name,...dom});
      continue;
    }
    if(!a)continue;
    const type=s.ty.name,initial=constant(d.e,s);
    const fail=(at,msg)=>error('E0480',at.sp,msg);
    if(!['i32','bool','f32'].includes(type)||d.port==='input'||s.rt){
      fail(d,'state domains require a writable bool, i32 or f32 state');continue;
    }
    if(type==='bool'?typeof initial!=='boolean':!Number.isFinite(initial)){
      fail(d.e,'state domain needs a constant initial value');continue;
    }
    const strings=(attr,min,max)=>{
      if(!attr)return [];
      let args=attr.args;
      if(attr===a.choices&&args.length===1&&args[0].k==='member'&&args[0].name==='labels'){
        args=labelsOf(args[0],s);
        if(!args)return [];
      }
      if(args.length<min||args.length>max||args.some(x=>x.k!=='str'||x.parts.some(p=>!p.lit))){
        fail(attr,'expected '+(min===max?min:min+' to '+max)+' literal strings');return [];
      }
      const values=args.map(x=>x.parts.map(p=>p.lit).join(''));
      if(values.some(x=>!x.trim())||new Set(values).size!==values.length){
        fail(attr,'expected distinct nonempty strings');return [];
      }
      return values;
    };
    const dom={initial,keys:strings(a.keys,1,2),reset:strings(a.reset,1,1)[0]};
    if(a.range){
      if(a.choices||type==='bool'||a.range.args.length!==3){
        fail(a.range,'@range(min,max,step) requires a numeric state without @choices');continue;
      }
      const [min,max,step]=a.range.args.map(x=>constant(x,s));
      if(![min,max,step].every(Number.isFinite)||!(min<max&&step>0&&step<=max-min)){
        fail(a.range,'expected finite bounds min < max and 0 < step <= max - min');continue;
      }
      if(initial<min||initial>max){fail(d.e,'initial value outside @range');continue;}
      if(type==='f32'&&step<=halfGap(min,max)){
        fail(a.range,'step can round back to the same f32 value within the range');continue;
      }
      dom.range={min,max,step};
    }
    if(a.choices){
      if(type==='f32'){fail(a.choices,'@choices requires a bool or i32 state');continue;}
      const choices=dom.choices=strings(a.choices,2,type==='bool'?2:256);
      if(!choices.length)continue;
      if(type==='i32'&&(initial<0||initial>=choices.length)){
        fail(d.e,'initial index outside @choices');continue;
      }
    }
    if(a.keys&&(type==='bool'?dom.keys.length!==1:dom.range?dom.keys.length!==2:!dom.choices)){
      fail(a.keys,'@keys expects one toggle for bool, next and optional previous for @choices, or increase and decrease for @range');continue;
    }
    d.domain=dom;
    out.push({module:s.mod.name,name:s.name,type,...dom});
    const add=(code,mode,sp)=>{
      const last=owned.get(code);
      if(used.has(code)||last&&!(last.mode==='reset'&&mode==='reset')){
        error('E0482',sp,'conflicting key binding '+code,'use a distinct key or an explicit handler',
          [{msg:'other binding',sp:used.get(code)??last.sp}]);return;
      }
      owned.set(code,{mode,sp});
      const name=()=>({k:'name',name:s.name,sp});
      const num=v=>({k:type==='f32'?'float':type==='bool'?'bool':'int',v,sp});
      const bin=(op,a,b)=>({k:'bin',op,a,b,sp});
      const choose=(c,a,b)=>({k:'ifx',c,a,b,sp});
      const inc=mode==='next',op=inc?'+':'-';
      let e;
      if(mode==='reset')e=num(initial);
      else if(type==='bool')e={k:'un',op:'!',a:name(),sp};
      else if(dom.choices){
        const end=dom.choices.length-1;
        const wrap=bin('||',bin(inc?'>=':'<=',name(),num(inc?end:0)),bin(inc?'<':'>',name(),num(inc?0:end)));
        e=choose(wrap,num(inc?0:end),bin(op,name(),num(1)));
      }else{
        const {min,max,step}=dom.range;
        const limit=inc?max:min;
        const moved=bin(op,name(),num(step));
        // Compare before i32 arithmetic, which otherwise wraps at the limit.
        e=type==='i32'?choose(bin(inc?'>=':'<=',name(),num(inc?max-step:min+step)),num(limit),moved):
          {k:'call',f:{k:'name',name:inc?'min':'max',sp},args:[num(limit),moved],sp};
        // An explicit write can lie beyond either bound. The next generated
        // action re-enters at the nearest endpoint, without changing that write.
        const other=inc?min:max;
        e=choose(bin(inc?'<':'>',name(),num(other)),num(other),e);
      }
      const stmt={k:'assign',op:'=',target:name(),e,sp};
      s.mod.decls.push({k:'on',name:'key',arg:code,sub:'down',params:[],attrs:{},nsp:sp,sp,
        derived:{state:s.name,mode},body:{k:'block',body:[stmt],sp}});
    };
    dom.keys.forEach((key,i)=>add(key,i?'previous':'next',a.keys.args[i].sp));
    if(dom.reset)add(dom.reset,'reset',a.reset.args[0].sp);
  }
  return out;
}
