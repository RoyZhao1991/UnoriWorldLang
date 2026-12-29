// Optional private reproduction. Never import, compile or execute submitted programs.
// F is the sealed input tree. L contains the matching event streams and audits.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {L,F}=process.env;
assert.ok(F && L, "Private replay requires environment variables F and L");
const read=f=>fs.readFileSync(f,'utf8');
const load=f=>JSON.parse(read(f));
const enc=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const mem=new Map();
function n(s){if(!mem.has(s))mem.set(s,enc.encode(s).length);return mem.get(s);}
const rows=[],base=load(F+'/evidence/optimization-24h/trials/manifest.json');
const line=t=>t.split(/(?<=\n)/);
const prefix=(a,b)=>{
 let i=0,j=0;
 while(i<a.length&&i<b.length&&a[i]===b[i])i++;
 while(j+i<a.length&&j+i<b.length&&a[a.length-1-j]===b[b.length-1-j])j++;
 return i+j;
};
for(const key of load(L+'/registered.json').order){
 const [id,arm]=key.split('-'),path=L+'/'+key+'/',audit=load(path+'audit.json');
 const rec=read(path+'events.ndjson').trim().split('\n').map(JSON.parse);
 const root=base.input[arm==='T'?'three':'world']+'/';
 const src=Object.fromEntries(Object.keys(base.sha256).filter(x=>x.startsWith(root)).map(f=>[f.slice(root.length),read(F+'/'+f)]));
 const z={id,arm,visible:audit.traffic.visible,added:audit.source.final.added,hunks:audit.source.final.hunks,firstEditedAt:0,contextOffered:JSON.parse(rec[0].reply).tools.includes('"context"')?1:0};
 rows.push(z);
 const seen=new Map(),hit=new Set(),set=(k,v=1)=>z[k]=(z[k]??0)+v;
 let order=[],edited=false;
 for(const [ix,q] of rec.entries()){
   if(q.kind!=='request')continue;
   const t=JSON.parse(q.request),r=rec[ix+1+(rec[ix+1].kind==='snapshot'?1:0)];
   const req=n(q.request+'\n'),rep=n(r.reply+'\n'),a=JSON.parse(r.reply);
   const op=t.op??'context',kind=t.file?.startsWith('doc/')?'doc':'source';
   const action=['find','read'].includes(op)?kind+'.'+op:op;
   order.push(action);
   if(op==='read'||op==='find'){
     const k=kind+'.'+op;
     set(k+'.payloadHits',op==='find'?a.hits?.length??0:(a.to??0)-(a.from??1)+1);
   }
   set(action+'.calls');set(action+'.requests',req);set(action+'.replies',rep);
   if(a.ok===false){set('unsuccessful');continue;}
   if(op==='edit'){
     if(t.replace){
       const pairs=t.replace.filter(([x,y])=>x.trim()!==y.trim());
       set('skipWhitespaceJSON',n(JSON.stringify(t)+'\n')-n(JSON.stringify({...t,replace:pairs})+'\n'));
     }
     if(!edited){z.firstEditedAt=order.length;edited=true;}
     if(t.replace)for(const [x,y]of t.replace){
       set('anchors');set('anchorTokens',n(x));set('replacementTokens',n(y));
       set('anchorChars',x.length);set('copiedBoundaryChars',prefix(x,y));
       if(x.trim()===y.trim())set('whitespacePairs');
       if(!Object.hasOwn(src,t.file))continue;
       const lo=src[t.file].indexOf(x);if(lo<0)continue;
       const first=src[t.file].slice(0,lo).split("\n").length;
       const last=line(src[t.file].slice(0,lo+x.length)).length;
       const original=line(src[t.file]);
       for(let i=first;i<=last;i++)if(!hit.has(t.file+'#'+i)&&original[i-1]?.trim())set('anchorLineNotInReads');
     }else set('fullFileEdits');
   }
   if(op!=='read'&&op!=='find')continue;
   const lines=op==='find'?a.hits:line(a.text).map((s,j)=>[t.file,a.from+j,s]);
   if(op==='find'){
     for(const radius of [32,64,96]){
       const alt={...a,hits:lines.map(([f,i,s])=>{
         const qs=(Array.isArray(t.query)?t.query:[t.query]).filter(q=>s.includes(q));
         const lo=Math.max(0,Math.min(...qs.map(q=>s.indexOf(q)))-radius),hi= Math.max(...qs.map(q=>s.lastIndexOf(q)+q.length))+radius;
         if(s.length<=160||lo===0&&hi>=s.length)return [f,i,s];
         return [f,i,s.slice(lo,hi),lo,s.length];
       })};
       set(kind+'.deltaJSON'+radius,rep-n(JSON.stringify(alt)+'\n'));
     }
     set(kind+'.omittedHits',a.total-lines.length);if(!lines.length)set(kind+'.emptyQueries');}
   for(const [f,i,s]of lines){
     const k=f+'#'+i,sig=JSON.stringify([f,i,s]);
     if(!edited&&kind==='source'&&line(src[f])[i-1]===s)hit.add(k);
     const cost=n(s);set(kind+'.raw',cost);set(kind+'.lines');
     if(edited)set(kind+'.afterEdit',cost);
     if(seen.has(sig)){
       set(kind+'.repeat',cost);set(kind+'.repeatLines');
       set(kind+'.'+seen.get(sig)+'To'+op,cost);
     }else seen.set(sig,op);
     if(op==='find'){
       const qs=Array.isArray(t.query)?t.query:[t.query];
       let min=s.length,max=0;
       for(const b of qs){const p=s.indexOf(b);if(p<0)continue;min=Math.min(min,p);max=Math.max(max,s.lastIndexOf(b)+b.length);}
       if(s.length>160){
         set(kind+'.longRows');set(kind+'.longCost',cost);
         const left=s.slice(0,Math.max(0,min-64)),right=s.slice(max+64);
         set(kind+'.longHead',n(left));set(kind+'.longTail',n(right));
         const clipped=(left?'…':'')+s.slice(left.length,s.length-right.length)+(right?'…':'');
         set(kind+'.snippetDelta',cost-n(clipped));
       }
     }
   }
 }
 z.actions=order;
 for(const [f,s]of Object.entries(src))line(s).forEach((v,i)=>{
   set('originalRows');set('originalRaw',n(v));
   if(!hit.has(f+'#'+(i+1))){set('unseenRows');set('unseenRaw',n(v));}
 });
 z.initial=n(rec[0].handshake+'\n')+n(rec[0].reply+'\n');
 assert.equal(z.initial+Object.keys(z).filter(k=>k.endsWith('.requests')||k.endsWith('.replies')).reduce((v,k)=>v+z[k],0),z.visible);
}
const total={};
for(const arm of ['W0','W1','T']){
 const t=total[arm]={};for(const z of rows.filter(x=>x.arm===arm))for(const [k,v]of Object.entries(z))if(typeof v==='number')t[k]=(t[k]??0)+v;
}
const evidence=new URL('../../../../evidence/optimization-24h/revision/usage/measures.json',import.meta.url);
assert.deepEqual({rows,total},load(evidence));
console.log('Private replay matched all '+rows.length+' sessions and totals.');
