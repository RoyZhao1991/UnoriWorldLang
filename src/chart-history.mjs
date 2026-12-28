// A history is a projection of accepted simulation samples, independent of
// the renderer and the presentation clock. Each explicit call writes every
// source once. Charts sharing a recorder also share rings and projections.
import {T} from './types.mjs';

const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const identifier=x=>typeof x==='string'&&/^[A-Za-z_]\w*$/.test(x)&&!(x in Object.prototype);
const families=['line','area','column','bar','heatmap','table','kpi'];
// Bound expansion before creating any IR. Limits apply to total cells and
// scalar samples, not a fixed number of channels or a particular vector width.
const cellsLimit=4096,wordsLimit=1048576;

export function declareChartHistories(main,diags,{define,mkFn,states,constant}){
  const d=main.decls.find(x=>x.k==='presentation');
  if(!Array.isArray(d?.value?.chapters))return;
  const groups=new Map();
  let cells=0;
  const span=path=>d.spans.get(path)??d.sp;
  const bad=(path,msg,help)=>diags.error('E0270',span(path),path+' — '+msg,help);
  function walk(nodes,path){
    if(!Array.isArray(nodes))return;
    for(const [i,node] of nodes.entries()){
      if(!record(node))continue;
      const key=path+'.nodes.'+i;
      if(Object.hasOwn(node,'history'))chart(node,key);
      if(node.nodes)walk(node.nodes,key);
    }
  }
  function chart(n,key){
    const h=n.history,p=key+'.history';
    if(n.kind!=='chart'||!families.includes(n.type))return bad(p,'history needs a chart with numeric series',families.join(', '));
    if(['rows','fields','dataset','drill','group'].some(k=>Object.hasOwn(n,k)))
      return bad(p,'history supplies its own rows','remove rows, fields, group, drill or dataset');
    if(!record(h))return bad(p,'expected a history declaration');
    for(const k of Object.keys(h))if(!['record','every','count','nowLabel'].includes(k))
      return bad(p+'.'+k,'unknown history field','record, every, count, nowLabel');
    const {record:name,count,every,nowLabel='现在'}=h;
    if(!identifier(name))return bad(p,'record needs the name of a new WL function');
    if(main.syms.has(name))return bad(p+'.record','record function '+name+' conflicts with an existing declaration');
    if(typeof nowLabel!=='string'||!nowLabel.trim())return bad(p+'.nowLabel','expected a nonempty label');
    if(!Number.isSafeInteger(count)||count<2||d.units.has(p+'.count'))
      return bad(p,'history count must be an integer >= 2 including now');
    const unit=d.units.get(p+'.every');
    if(typeof every!=='number'||!(every>0)||unit&&!['ms','s'].includes(unit))
      return bad(p,'history every needs a positive step count or a duration in s or ms');
    let stride=every;
    if(unit){
      const clock=main.decls.find(x=>x.k==='program')?.fields.find(f=>f.name==='tick_rate');
      const rate=clock?constant(clock.value):60;
      const ticks=every*rate;
      stride=Math.round(ticks);
      // The declared WL rate is f32. Only absorb its rounding error.
      if(!(stride>=1)||Math.abs(stride-ticks)>Math.min(1e-5,1e-7*ticks))
        return bad(p+'.every','duration must span a whole number of steps at the program tick_rate','use an integer number of accepted steps instead');
    }
    if(!Number.isSafeInteger(stride))return bad(p+'.every','history needs a whole number of steps');
    if(!Array.isArray(n.series)||!n.series.length)return bad(key,'history needs at least one numeric series');
    if(count*n.series.length>cellsLimit-cells)return bad(p,'chart histories exceed '+cellsLimit+' visible values per program');
    const length=1+(count-1)*stride;
    if(length>wordsLimit)return bad(p,'history exceeds '+wordsLimit+' scalar samples');
    cells+=count*n.series.length;
    const keys=new Set(),cols=[];
    for(const [i,column] of n.series.entries()){
      const at=key+'.series.'+i,a=typeof column==='string'?{key:column}:column;
      if(!record(a)||typeof a.key!=='string'||!/^[a-zA-Z_][\w-]*$/.test(a.key)||
          a.key in Object.prototype||['key','label','color'].includes(a.key)||keys.has(a.key))
        return bad(at,'expected a unique series key other than key, label or color');
      keys.add(a.key);
      const path=Object.hasOwn(a,'from')?a.from:'outputs.'+a.key;
      const match=typeof path==='string'&&/^outputs\.([A-Za-z_]\w*)(?:\.([0-3]))?$/.exec(path);
      const decl=match&&main.syms.get(match[1])?.decl;
      const type=decl?.tyx?.name,part=match?.[2];
      if(!decl||decl.port!=='output'||decl.tyx.mod||
        !(part===undefined?['f32','i32'].includes(type):/^vec[234]$/.test(type)&&+part<+type.at(-1)))
        return bad(at,'unknown or nonnumeric history source '+String(path),'use an output i32, f32 or a vector component such as from:"outputs.point.0"');
      cols.push({key:a.key,decl,type:part===undefined?type:'f32',part,id:match[1]+(part===undefined?'':'-'+part)});
    }
    if(n.select&&!keys.has(n.select.field)&&!['key','label'].includes(n.select.field))
      return bad(key+'.select','unknown history selection field');
    if(!groups.has(name))groups.set(name,{name,sp:span(p+'.record'),length:0,sources:new Map()});
    const group=groups.get(name);
    group.length=Math.max(group.length,length);
    for(const c of cols){
      if(!group.sources.has(c.id))group.sources.set(c.id,{...c,lags:new Map()});
    }
    n.rows=Array.from({length:count},(_,i)=>{
      const lag=count-i-1,steps=stride*lag;
      const time=Number((lag*every*(unit==='ms'?1000:1)).toPrecision(12));
      const row={key:lag?'ago'+lag:'now',label:lag?'−'+time+(unit?' '+unit:''):nowLabel};
      for(const c of cols){
        const {lags}=group.sources.get(c.id);
        // Hyphens are legal in presentation paths, never in WL identifiers.
        const port='history-'+name+'-'+c.id+'-'+steps;
        lags.set(steps,port);
        row[c.key]='{outputs.'+port+'}';
      }
      return row;
    });
    n.history={record:name,count,stride,nowLabel,...(unit?{seconds:every}:{})};
  }
  for(const [i,c] of d.value.chapters.entries())walk(c?.nodes,'chapters.'+i);
  if(!groups.size)return;
  let words=0;
  for(const g of groups.values()){
    words+=g.sources.size*g.length;
    if(words>wordsLimit)return diags.error('E0270',g.sp,'chart histories exceed '+wordsLimit+' scalar samples per program');
    g.fn=lower(g);
  }

  function lower({name,sp,length,sources}){
    const body=[],cursor='history-'+name+'-cursor';
    const int=v=>({k:'int',v,sp}),ref=name=>({k:'name',name,sp});
    const bin=(op,a,b)=>({k:'bin',op,a,b,sp});
    const index=(array,i)=>({k:'index',a:ref(array),i,sp});
    const write=(target,e)=>body.push({k:'assign',op:'=',target,e,sp});
    function state(name,type,e,port=null,array=false){
      let tyx={k:'tname',name:type,sp};
      if(array){
        tyx={k:'tarray',el:tyx,n:int(length),sp};
        e={k:'repeat',a:e,n:int(length),sp};
      }
      const decl={k:'state',pub:false,name,sp,nsp:sp,attrs:{},tyx,e,port};
      const sym={k:'state',pub:false,name,sp,decl};
      define(main,sym);
      states.push(sym);
    }
    state(cursor,'i32',int(0));
    const offset=k=>bin('%',bin('+',ref(cursor),int(k)),int(length));
    write(ref(cursor),offset(1));
    for(const {decl,type,part,id,lags} of sources.values()){
      const ring='history-'+name+'-'+id+'-samples';
      const component=a=>part===undefined?a:{k:'member',a,name:'xyzw'[part],sp,nsp:sp};
      const initial=()=>component(structuredClone(decl.e));
      state(ring,type,initial(),null,true);
      write(index(ring,ref(cursor)),component(ref(decl.name)));
      for(const [lag,port] of lags){
        // Latch now too. A rejected step may have edited its original port.
        state(port,type,initial(),'output');
        write(ref(port),lag?index(ring,offset(length-lag)):component(ref(decl.name)));
      }
    }
    const fn=mkFn(main,name,sp,[],T.void,{k:'block',body,sp});
    define(main,fn);
    return fn;
  }
  return (handlers,events)=>{
    const seen=new Set();
    function visit(fn){
      if(!fn||seen.has(fn))return;
      seen.add(fn);
      for(const call of fn.calls??[])visit(call.fn);
    }
    for(const h of handlers)if(h.on!=='view')visit(h.fn);
    for(const event of events)for(const h of event.handlers)visit(h.fn);
    for(const {fn,name,sp} of groups.values())if(!seen.has(fn))
      diags.error('E0270',sp,'history recorder '+name+' has no reachable simulation call','call '+name+'() after committing a successful step or event');
  };
}
