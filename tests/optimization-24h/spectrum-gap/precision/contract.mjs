// Diagnostic structural comparison over a restricted WGSL expression subset.
// No shader generation or replacement. Unknown declarations fail the proof.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const js=path=>readFileSync(path,'utf8');
let rawWorld=js('ref.wgsl');
const peer=js('../ref/tests/mesh-relief/lighting.wgsl');
function scan(source){
 const tokens=source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g,' ').match(/\b[A-Za-z_]\w*|(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][-+]?[0-9]+)?[fhu]?|[^\s]/g);
 const defs=new Map(),structs=new Map();
 for(let i=0;i<tokens.length;i++){
   const k=tokens[i];if(k!=='fn'&&k!=='struct')continue;
   const name=tokens[i+1],first=tokens.indexOf('{',i+2);
   let nesting=1,j=first+1;
   while(nesting&&j<tokens.length){if(tokens[j]==='{')nesting++;if(tokens[j]==='}')nesting--;j++;}
   const names=(a,b)=>tokens.slice(a,b).flatMap((t,n)=>tokens[a+n+1]===':'?[t]:[]);
   if(k==='struct')structs.set(name,names(first+1,j-1));
   else defs.set(name,{args:names(i+2,first),body:tokens.slice(first+1,j-1)});
   i=j-1;
 }
 return {defs,structs};
}
function check(raw,canonical){
 const graph=[],ids=new Map(),types=new Map(),proof=[];
 const node=(name,...args)=>{
   const value=[name,...args],key=JSON.stringify(value);
   if(ids.has(key))return ids.get(key);
   const n=graph.length;graph.push(value);ids.set(key,n);return n;
 };
 const num=x=>node('const '+String(Math.fround(x)));
 const inputs=Object.fromEntries(['point','normal','localPoint','idNormal','tint','control','camera','uv'].map(k=>[k,node('input '+k)]));
 const {point,normal,localPoint,idNormal,tint,control,camera,uv}=inputs;
 const record=fields=>{const i=node('struct '+types.size);types.set(i,fields);return i;};
 const read=(v,k)=>types.has(v)?types.get(v)[k]:node('.'+k,v);
 const global={U:record({0:control}),F:record({4:camera}),true:node('true'),false:node('false')};
 const o=record({world:point,local:localPoint,normal,tint,uv,attr:idNormal});
 function invoke(mod,name,args,stop){
   const {defs,structs}=mod;
   if(structs.has(name)){
     const fields=structs.get(name);assert.equal(fields.length,args.length,name);
     return record(Object.fromEntries(fields.map((k,i)=>[k,args[i]])));
   }
   if(!defs.has(name)){
     if(name==='f32'){assert.equal(args.length,1);return args[0];}
     if(canonical&&name==='max'&&args[1]===num(0)&&graph[args[0]][0]==='max'&&graph[args[0]][1]===num(0)){
       proof.push('max(max(0,x),0) = max(0,x), x finite real');return args[0];
     }
     return node(name,...args);
   }
   const {args:params,body:t}=defs.get(name);
   assert.equal(args.length,params.length,name);
   const ctx={...global,...Object.fromEntries(params.map((p,i)=>[p,args[i]]))};
   let i=0;
   const expect=v=>assert.equal(t[i++],v,name+' '+t.slice(i-5,i+6).join(' '));
   const prec={'+':1,'-':1,'*':2,'/':2};
   function expr(priority=0){
     let v;const k=t[i++];
     if(k==='('){v=expr();expect(')');}
     else if(k==='-')v=node('neg',expr(3));
     else if(/^[0-9.]/.test(k))v=num(parseFloat(k));
     else if(t[i]==='('){
       i++;const units=[];
       while(t[i]!==')'){units.push(expr());if(t[i]!==')')expect(',');}
       i++;v=invoke(mod,k,units);
     }else {assert.ok(Object.hasOwn(ctx,k),name+' '+k);v=ctx[k];}
     for(;;){
       if(t[i]==='.'){i++;v=read(v,t[i++]);}
       else if(t[i]==='['){i++;const j=Number(t[i++]);expect(']');v=read(v,j);}
       else if(prec[t[i]]>priority){const op=t[i++];v=node(op,v,expr(prec[op]));}
       else break;
     }
     assert.equal(typeof v,'number');return v;
   }
   while(i<t.length){
     if(t[i]==='return'){i++;const val=expr();expect(';');assert.equal(i,t.length);return val;}
     expect('let');const n=t[i++];if(t[i]===':'){i+=2;}
     expect('=');ctx[n]=expr();expect(';');if(n===stop)return ctx[n];
   }
   throw Error('function did not terminate '+name);
 }
 const wl=scan(rawWorld),other=scan(raw);
 const surface=invoke(wl,'fs_0',[o],'s');
 assert.equal(read(surface,'unlit_'),global.true);
 assert.match(rawWorld,/const HEIGHT_FOG=false/);
 const left=read(surface,'glow_');
 const returned=invoke(other,'lighting',[point,idNormal,localPoint,control,camera]);
 assert.equal(graph[returned][0],'vec4f');assert.equal(graph[returned][2],num(1));
 const right=graph[returned][1];
 function compact(entry){
   const visited=new Map(),items=[];
   function walk(i){
     if(visited.has(i))return visited.get(i);
     const [name,...args]=graph[i];const child=args.map(walk),number=items.length;
     items.push([name,...child]);visited.set(i,number);return number;
   }
   walk(entry);return items;
 }
 const a=compact(left),b=compact(right);
 const hash=A=>createHash('sha256').update(JSON.stringify(A)).digest('hex');
 return {equal:left===right,proof,counts:[a.length,b.length],hashes:[hash(a),hash(b)],first:a.findIndex((row,i)=>JSON.stringify(row)!==JSON.stringify(b[i])),a,b};
}
const output=[];
for(const [name,source,canonical]of [['strict',peer,false],['finite',peer,true],
  ['negative',peer.replace('132.*heat','133.*heat'),true]]){
 const {a,b,...r}=check(source,canonical);console.log(name,r);
 if(!r.equal&&r.first>=0)console.log('first',a[r.first],b[r.first]);
 output.push({name,...r,a,b});
}
assert.deepEqual(output.map(r=>r.equal),[false,true,false]);
rawWorld=js('opaque.wgsl');
const opaque=check(peer,true);
assert.deepEqual(opaque.hashes,output[1].hashes);
console.log('masked',opaque.equal,opaque.counts);
writeFileSync('graph.json',JSON.stringify(output,null,2)+'\n');
