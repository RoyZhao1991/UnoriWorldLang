// View-only inputs. Layout never participates in the simulation state.
import {createLedger} from '../runtime/ledger.js';
import {T,arrayOf} from './types.mjs';
const limit=1048576;
// One vec4 per texel. Keep the view-only fields within 64 MiB in Wasm
// and the same maximum in the shared WebGPU field binding.
const maxSide=2048,maxTexels=maxSide*maxSide;
const path=/^([A-Za-z_][\w-]*)\.([A-Za-z_][\w-]*)$/;
export function declareImprints(modules,main,define,constant,error){
  let total=0,texels=0;
  const bindings=[];
  for(const m of modules)for(const d of m.decls)if(d.k==='imprint'){
    const {name,nsp:sp,source,destination}=d;
    const sym=m.syms.get(name);
    if(sym?.decl!==d)continue;
    const count=constant(d.count,m);
    const valid=Number.isInteger(count)&&count>0&&count<=limit;
    if(!valid|| (total+=count)>limit)
      error('E0470',d.count.sp,'imprint needs a positive constant count, at most '+limit+' points per program');
    sym.ty=arrayOf(T.vec4,valid?count:1);
    if(d.pub||m!==main)error('E0470',sp,'declare imprint in the main module without pub');
    const slots={points:name};
    for(const [key,ty] of Object.entries({box:T.vec4,target:T.vec4,clusters:T.i32,status:T.i32,selected:T.bool,...(d.fit?{fit:T.vec4}:{}),...(d.morph?{progress:T.f32}:{}),...(d.profile?{profile:sym.ty}:{})})){
      const id=slots[key]=name+'_'+key;
      define(m,{k:'imprint',name:id,sp,ty,pub:false});
    }
    let field;
    if(d.field){
      const side=constant(d.field,m);
      if(!Number.isInteger(side)||side<2||side>maxSide)
        error('E0470',d.field.sp,'imprint field side must be an i32 constant from 2 to '+maxSide);
      else if((texels+=side*side)>maxTexels)
        error('E0470',d.field.sp,'imprint fields exceed the combined '+maxTexels+' texel (64 MiB) budget');
      else {
        field=side;
        slots.field=name+'_field';
        define(m,{k:'imprint',name:slots.field,sp,ty:arrayOf(T.vec4,side*side),inkField:side,pub:false});
      }
    }
    if(!path.test(source.v)||destination&&!path.test(destination.v)){
      error('E0470',d.sp,'use "textId.runId" and optionally to "chartId.rowKey"');continue;
    }
    const [owner,run]=source.v.split('.'),[chart,key]=destination?.v.split('.')??[null,null];
    const b={name,owner,run,chart,key,count,slots};
    if(field)b.field=field;
    if(d.morph)b.morph=d.morph;
    if(d.profile)b.profile=true;
    if(d.fit)b.placement={
      objective:'maximize uniform scale',ratio:'run width / run height',
      inside:'presentation body',exclude:['intro','content'],whenEmpty:'zero rectangle'
    };
    bindings.push(b);
  }
  if(bindings.length)return bindings;
}

const gather=nodes=>(Array.isArray(nodes)?nodes:[]).flatMap(n=>n.kind==='group'?[n,...gather(n.nodes)]:[n]);
// Plan only during web packaging. Never copy authored strings into a script.
// The standalone payload and the source application keep the same ABI.
export function faceIndices({presentation:spec,imprints}){
  if(!imprints||!(spec?.fonts?.length>1)||spec.chapters.length<2)return;
  const groups=new Map();
  for(const [i,b] of imprints.entries()){
    if(!b.morph||!b.field||b.field>1024||b.count>65536)continue;
    if(!groups.has(b.owner))groups.set(b.owner,new Map());
    groups.get(b.owner).set(b.run,i);
  }
  if(!groups.size)return;
  const plans=imprints.map(()=>[]);
  for(const c of spec.chapters)for(const n of gather(c.nodes)){
    const group=groups.get(n.id);
    if(!group||!Array.isArray(n.rich))continue;
    for(const r of n.rich){
      const index=group.get(r?.id);
      if(index===undefined)continue;
      const family=r.font??n.font??spec.font,weight=String(r.weight??n.weight??400);
      const k=spec.fonts.findIndex(f=>f.family===family&&String(f.weight??400)===weight);
      if(k>=0&&!plans[index].includes(k))plans[index].push(k);
    }
  }
  if(plans.some(a=>a.length>1))return plans.map(a=>a.length>1?a:null);
}

export function checkImprints(bindings,main,presentation,error){
  const chapters=presentation?.chapters.map(c=>gather(c.nodes))??[];
  const used=new Set();
  let totals;
  for(const b of bindings??[]){
    const {owner,run,chart,key}=b,decl=main.syms.get(b.name).decl;
    const bad=(msg,target=false)=>error('E0470',target?decl.destination.sp:decl.source.sp,msg);
    const id=owner+'.'+run;
    if(used.has(id))bad('duplicate imprint source '+id);
    used.add(id);
    let found=false;
    for(const nodes of chapters){
      const n=nodes.find(o=>o.id===owner);
      if(!n)continue;
      const rich=Array.isArray(n.rich)?n.rich:[];
      const runs=rich.filter(x=>x?.id===run);
      const r=runs[0];
      if(rich.some(x=>x?.id!=null&&!['string','number'].includes(typeof x.id))||
         runs.length!==1||n.kind!=='text'||n.path||n.vertical||n.motion||r?.motion||
         typeof r?.text!=='string'||/[\r\n]/.test(r.text)){
        bad('imprint needs one named horizontal text run without run motion');break;
      }
      if(found&&b.text!==r.text){bad('the data source of '+id+' changes between chapters');break;}
      found=true;b.text=r.text;
      // Atomize this run so paragraph recomposition never splits its ink.
      r.nowrap=true;
      if(!chart)continue;
      const dest=nodes.find(o=>o.id===chart);
      if(!dest||dest.kind!=='chart'||!['bar','column'].includes(dest.type)||
          dest.series||dest.group||dest.drill||dest.dataset||dest.fields||!Array.isArray(dest.rows)){
        bad('an imprint target needs a single-series column or bar chart in the same chapter',true);break;
      }
      const rows=dest.rows.filter(row=>row?.key===key);
      if(rows.length!==1||rows[0].value!==r.text||!/^\{(?:values|outputs|totals)\.[\w-]+\}$/.test(r.text)){
        bad('target row and source run need the same data binding and a unique row key',true);break;
      }
      const [kind,field]=r.text.slice(1,-1).split('.');
      const port=main.syms.get(field);
      if(kind==='totals'&&!totals)totals=presentation.ledger?createLedger(presentation.ledger).totals():{};
      if(kind==='outputs'&&(!port?.decl||port.decl.port!=='output'||![T.i32,T.f32].includes(port.ty))||
          kind==='values'&&!['f32','i32','integer','decimal','percent'].includes(presentation.controls?.[field]?.type)||
          kind==='totals'&&!Object.hasOwn(totals,field))bad('unknown or nonnumeric reading '+r.text);
    }
    if(!found)bad('missing presentation text run '+id);
  }
}
