const I=v=>({o:'c',t:'i32',v});
const ret=()=>({o:'ret',es:[]});
const block=(body=[],lab=0)=>({o:'block',body,lab});
const call=fn=>({o:'call',args:[],outs:[],fn});
const store=()=>({o:'st',t:'i32',a:I(0),off:0,e:I(9)});
function freeze(v){
  if(v===null||typeof v!=='object'||Object.isFrozen(v))return;
  for(const k in v)if(k!=='fn')freeze(v[k]);
  Object.freeze(v);
}
function tree(n){
  const a=[];
  while(n>=3){a.push(store());n-=3;}
  while(n>0){a.push(block([],n));n--;}
  return a;
}
const fn=(name,body=[])=>({name,params:0,locals:[],results:[],labels:4,body});
export function shape(width,rootSize,count,variant='direct'){
  const g=fn('callee',[...tree(width-1),ret()]);
  const f=fn('root');
  const funcs=[f,g];
  const uses=Array.from({length:count},()=>call(g));
  if(variant==='nested'){
    const x=fn('helper',[store(),ret()]);
    funcs.push(x);
    g.body=[{o:'if',c:I(1),th:[call(x)],el:[block([call(x)])]},ret()];
  }
  if(variant==='checked'){
    const x=fn('checked');
    x.params=1;x.locals=['i32'];x.results=['i32'];
    const value={o:'l',t:'i32',id:0};
    x.body=[{o:'nz',site:1,e:value},{o:'if',c:value,th:[{o:'ret',es:[value]}],el:[]},{o:'ret',es:[I(0)]}];
    funcs.push(x);g.locals=['i32'];
    g.body=[block([{o:'call',args:[I(3)],outs:[0],fn:x}],1),ret()];
  }
  if(variant==='self')g.body=[call(g),ret()];
  if(variant==='mutual'){
    const h=fn('helper',[call(g),ret()]);
    funcs.push(h);g.body=[call(h),ret()];
  }
  if(variant==='growth'){
    const h=fn('helper',[...tree(96),ret()]);
    funcs.push(h);g.body=[call(h),ret()];
  }
  if(variant==='shared'){
    const h=fn('helper',g.body);
    funcs.push(h);uses[uses.length-1]=call(h);
  }
  f.body=[...tree(rootSize-count-1),...uses,ret()];
  const visits={passes:0,nodes:0};
  const a=f.body;
  Object.defineProperty(a,Symbol.iterator,{value(){
    visits.passes++;visits.nodes+=this.length;
    return Array.prototype[Symbol.iterator].call(this);
  }});
  for(const x of funcs){
    let body=x.body;
    freeze(body);
    Object.defineProperty(x,'body',{enumerable:true,get(){return body;},set(v){freeze(v);body=v;}});
  }
  return {visits,m:{funcs,sites:variant==='checked'?[{}]:[],exports:{root:f}}};
}
export const scenarios=[
  [90,120,2],[91,120,2],[91,120,1],[8,60000,2],[8,60001,2],[8,512,128],
  ...['nested','self','mutual','growth','shared','checked'].map(v=>[5,125,2,v])
];
