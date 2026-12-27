// Expand checked literal profiles through the regular parser. Nothing in the
// human intent or in a user-supplied key is copied into generated source.
import {parse} from './parser.mjs';
import {resolveMatter,pack} from './matter.mjs';

function literal(value,text){
 if(value.k==='color')return text.slice(value.sp[1],value.sp[2]);
 if(value.k==='un'&&value.op==='-'&&['float','int'].includes(value.a.k))return -value.a.v;
 if(value.k==='float'||value.k==='int')return value.v;
 throw Error('材质参数只接受数字或 #RRGGBB 字面量');
}
export function lowerRecipes(decls,text,diags){
 if(!decls.some(d=>d.k==='recipe'))return decls;
 const parseGenerated=(code,label)=>parse(code,diags.addFile('<matter '+label+'>',code),diags);
 const existing=decls.find(d=>d.k==='use'&&d.path==='std/matter');
 let alias=existing?.name??'matterInternal';
 const out=[];
 if(!existing){
   while(decls.some(d=>d.name===alias))alias+='_';
   out.push(...parseGenerated('use '+alias+' from "std/matter"','import'));
 }
 for(const d of decls){
   if(d.k!=='recipe'){out.push(d);continue}
   let result,span=d.psp;
   try{
     const options=Object.create(null);
     for(const field of d.options){
       span=field.sp;
       if(Object.hasOwn(options,field.name))throw Error('重复参数 '+field.name);
       options[field.name]=literal(field.value,text);
     }
     span=d.psp;
     result=resolveMatter(d.intent,options);
   }catch(error){
     diags.error('E0451',span,error.message,'wl catalog matter --json');
     continue;
   }
   for(const w of result.warnings)diags.warn('W0452',d.psp,w);
   const {profile}=result;
   const vectors=packet=>Object.entries(packet).map(([k,v])=>k+':vec4('+v.map(x=>x.toFixed(10)).join(',')+')');
   const pub=d.pub?'pub ':'', spec=d.name+'_spec', cls=alias+'.Profile';
   const fields=vectors(pack(profile)),law=alias+'.Law';
   const code=pub+'const '+d.name+'_law:'+law+'='+law+'{'+vectors(profile.response).join(',')+'}\n'+
     pub+'const '+spec+':'+cls+'='+cls+'{'+fields.join(',')+'}\n'+
     pub+'material '+d.name+(profile.medium?' medium':'')+' { surface(f){ return '+alias+'.'+
     (profile.medium?'transmit':'shade')+'(f,'+spec+') } }';
   for(const item of parseGenerated(code,d.name)){
     item.nsp=d.nsp;
     if(item.k==='material'){item.attrs=d.attrs;item.sp=d.sp}
     out.push(item);
   }
 }
 return out;
}
