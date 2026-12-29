// Read-only replay on frozen, allowlisted texts. No import or execution of submissions.
import {readFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {isDeepStrictEqual as same} from 'node:util';
import {pinnedQueries,hashes} from './pinned.mjs';
import {encoder,decoder,lineReferences} from './codec.mjs';

const get=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const data=path=>JSON.parse(get(path));
const j=JSON.stringify;
const sum=(arr,fn)=>arr.reduce((s,x)=>s+fn(x),0);
const inc=(o,k,n=1)=>{o[k]=(o[k]??0)+n};
const {F,L}=process.env;
if(!F||!L)throw Error('Private replay requires F and L');
const f=pathToFileURL(resolve(F)+sep).href, l=pathToFileURL(resolve(L)+sep).href;
const evidence='../../../../evidence/optimization-24h/revision/';
const {sourceQuery,sourceSites,revision,named,reference}=await pinnedQueries();
const digest=s=>createHash('sha256').update(s).digest('hex');
const frozen=data(f+'evidence/optimization-24h/trials/manifest.json'), lock=data(f+'trial-lock.json').record;
const prior=data(evidence+'usage/measures.json');
let marker='start';
function check(condition,label){if(!condition)throw Error('check failed '+label);}
const enc=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const cache=new Map();
function rawTokens(text) {
  if(!cache.has(text))cache.set(text,enc.encode(text+'\n').length);
  return cache.get(text);
}
const tokens=x=>rawTokens(j(x));
const noEnd=s=>s.replace(/\r?\n$|\r$/u,'');
const allLines=new Map();
const originalLines=s=>{
  if(!allLines.has(s))allLines.set(s,s.split(/(?<=\n)/u));
  return allLines.get(s);
};
const sortFiles=(a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0;
function inventories(arm){
  const type=arm==='T'?'three':'world',base=frozen.input[type]+'/';
  const source=new Map(),doc=new Map();
  for(const key of Object.keys(frozen.sha256).filter(k=>k.startsWith(base)).sort()){
    const text=get(f+key);
    check(digest(text)===frozen.sha256[key],'source hash');
    source.set(key.slice(base.length),text);
  }
  for(const [file,path] of Object.entries(lock.references[type]).sort(sortFiles)){
    const text=get(f+path);
    check(digest(text)===lock.files[path],'reference hash');
    doc.set(file,text);
  }
  return {source,doc};
}
const frozenFiles={W:inventories('W1'),T:inventories('T')};
function baseline(q,a,files,doc){
  const filename=x=>doc?x.slice(4):x;
  const id=(name,n)=>j([name,n]);
  const result=new Map();
  const file=q.file===undefined?undefined:filename(q.file);
  check(file===undefined||files.has(file),'file in supplied corpus');
  function record(name,line,text){
    check(originalLines(files.get(name))[line-1]===text,'original row');
    const key=id(name,line);
    check(!result.has(key),'unique response id');
    const body=noEnd(text);
    const queries=q.op==='find'?(Array.isArray(q.query)?q.query:[q.query]):[];
    const matches=queries.map(t=>body.indexOf(t)).filter(x=>x>=0);
    const col=q.op==='read'?1:Math.min(...matches)+1;
    result.set(key,{name,line,body,col,end:text.slice(body.length)});
  }
  if(q.op==='find'){
    for(const [path,n,text] of a.hits)record(filename(path),n,text);
  }else{
    const raw=originalLines(a.text);
    check(raw.length===a.to-a.from+1,'row count');
    check(a.lines===originalLines(files.get(file)).length,'file rows');
    raw.forEach((text,i)=>record(file,a.from+i,text));
  }
  const req=q.op==='find'
    ? {find:q.query,...(file===undefined?{}:{file}),...(q.offset?{offset:q.offset}:{})}
    : {lines:[file,q.from??1,q.to??Number.MAX_SAFE_INTEGER]};
  return {req,result,file,start:q.offset??0,desired:q.op==='find'?a.total:result.size};
}
const protocol=(type,req)=>type==='doc'?{docs:req}:req;
const names=['first','cover','expand','full'];
function collectors(){
  return Object.fromEntries(names.map(name=>[name,{pack:encoder(true),unpack:decoder(true),ref:lineReferences(true),unref:lineReferences(false)}]));
}
const askCache=new Map();
function ask(req,docs,files){
  const q=sourceQuery(req,docs?64:undefined);
  check(q.limit===(req.limit??2600),'budget default');
  const k=j([docs,files===frozenFiles.T.source||files===frozenFiles.T.doc,req]);
  if(!askCache.has(k)){
    const reply=JSON.parse(j(sourceSites(q,files)));
    check(j(reply).length<=q.limit,'page budget');
    check(reply.ok===true,'supported response');
    for(const [name,version]of Object.entries(reply.versions))
      check(version===revision(files.get(name)),'correct version');
    const wire=JSON.parse(j(encoder()(reply)));
    check(same(reply,decoder()(wire)),'stateless roundtrip');
    askCache.set(k,{reply,plain:tokens(reply),compact:tokens(wire),reqCost:tokens(protocol(docs?'doc':'source',req))});
  }
  return askCache.get(k);
}
function run(mode,state,base,files,docs,find){
  const {req,result,start,desired}=base;
  const values={},seen=new Map(),extra=new Set(),notices=new Set(),stages=[];
  const observedOrder=[],oversized=new Set();
  function request(query,stage){
    const {reply,plain,compact,reqCost}=ask(query,docs,files);
    const packed=JSON.parse(j(state.pack(reply)));
    const referenced=JSON.parse(j(state.ref(reply)));
    check(same(reply,state.unref(referenced)),"line references roundtrip");
    inc(values,"referenced",reqCost+tokens(referenced));
    check(same(reply,state.unpack(packed)),'session roundtrip');
    inc(values,'calls');
    inc(values,stage+'Calls');
    inc(values,'request',reqCost);
    inc(values,'reply',plain);
    inc(values,'compactReply',compact);
    inc(values,'sessionReply',tokens(packed));
    inc(values,stage+'Tokens',reqCost+plain);
    if(query.limit>2600)inc(values,'raisedBudget');
    if(reply.next!==undefined)inc(values,'more');
    return reply;
  }
  function waitFor(query,n,phase,main=true){
    let offset=query.offset??0,goal=offset+n,rounds=0;
    do{
      check(rounds++<256,'bounded pages');
      const response=request({...query,...(offset?{offset}:{})},rounds===1?phase:'next');
      if(main){
        if(find)check(response.total===desired,'same total find');
        else if(rounds===1)inc(values,'readTotalDelta',response.total-desired);
      }
      for(const [index,site] of response.sites.entries()){
        const [name,line,col]=site.at;
        const k=j([name,line]);
        const target=result.get(k);
        const row=noEnd(originalLines(files.get(name))[line-1]??'');
        if(main)observedOrder.push(k);
        if(!target)extra.add(k);
        if(site.required!==undefined){
          notices.add(k);
          inc(values,'sizeNotices');
          if(target&&mode!=='first'){
            check(site.required>2600,'notice larger than budget');
            const payload=request({...query,offset:offset+index,limit:site.required},'retry');
            const replacement=payload.sites[0];
            check(payload.sites.length===1 && same(replacement.at,site.at) && replacement.required===undefined,'notice recovery');
            oversized.add(k);
            accept(k,replacement,row,target,main);
          }
        }else accept(k,site,row,target,main);
      }
      if(mode==='first'||response.next===undefined||response.next>=goal)break;
      check(response.next>offset,'offset advances');
      offset=response.next;
    }while(true);
  }
  function accept(k,site,row,target,main){
    const [,,col]=site.at;
    const begin=(site.from??1)-1;
    check(typeof site.text==='string'&&row.slice(begin,begin+site.text.length)===site.text,'body');
    if(site.from!==undefined)check(site.length===row.length && site.text.length<row.length,'labeled preview');
    else check(row===site.text,'unclipped body');
    if(!target)return;
    check(main?target.col===col:col===1,'one-based coordinate');
    if(main && site.from!==undefined){
      const terms=Array.isArray(req.find)?req.find:[req.find];
      for(const term of terms){
        const first=row.indexOf(term);
        if(first===-1)continue;
        check(begin<=first&&row.lastIndexOf(term)+term.length<=begin+site.text.length,'every literal retained');
      }
    }
    const old=seen.get(k);
    const entry=main?site:{at:old.at,text:site.text};
    seen.set(k,entry);
  }
  const query=mode==='full'&&find&&docs?{...req,around:Number.MAX_SAFE_INTEGER}:req;
  waitFor(query,result.size,'initial');
  const order=[...result.keys()];
  check(same(order.slice(0,observedOrder.length),observedOrder.slice(0,order.length)),'matching order');
  inc(values,'beforeExpand',sum([...seen.values()],x=>Number(x.from!==undefined)));
  if(mode==='expand'){
    let last;
    for(const [key,site] of seen)if(site.from!==undefined){
      const [file,n]=site.at;
      if(last&&last[0]===file&&last[2]+1===n)last[2]=n;
      else stages.push(last=[file,n,n]);
    }
    for(const lines of stages)waitFor({lines},lines[2]-lines[1]+1,'expand',false);
  }
  values.received=seen.size;
  values.missing=result.size-seen.size;
  values.extra=extra.size;
  values.previews=sum([...seen.values()],x=>Number(x.from!==undefined));
  values.complete=values.received-values.previews;
  values.exact=Number(!values.extra&&!values.missing);
  values.exactBody=Number(values.exact&&!values.previews);
  values.extraQueries=Number(values.extra>0);
  values.missingQueries=Number(values.missing>0);
  values.previewQueries=Number(values.previews>0);
  values.noticeQueries=Number(notices.size>0);
  values.recovered=oversized.size;
  values.multi=Number(values.calls>1);
  values.channels=values.request+values.reply;
  values.compact=values.request+values.compactReply;
  values.session=values.request+values.sessionReply;
  check(mode==='first'||values.missing===0,'coverage');
  check(!['expand','full'].includes(mode)||values.previews===0,'body coverage');
  check(values.channels===sum(['initial','next','retry','expand'],x=>values[x+'Tokens']??0),'channel consistency');
  return {values,seen};
}

// Unbudgeted comparison on *exactly* the original returned rows. This is
// computed locally after paging. It is not an invocation of a public API.
// A second variant recovers the archived reply byte for byte, including
// original line terminators and the original physical file row count.
function projection(base,q,a,files,docs,seen,unclipped,state){
  const {result,req,start,desired}=base;
  const sites=[...result.keys()].map(k=>seen.get(k));
  const names=[...new Set(sites.map(site=>site.at[0]))];
  const versions=Object.fromEntries(names.map(name=>[name,revision(files.get(name))]));
  const out={ok:true,total:desired,sites,...(a.next===undefined?{}:{next:a.next}),versions};
  const single=encoder()(out);
  const stateful=state.pack(out);
  check(same(out,decoder()(JSON.parse(j(single)))),'projection roundtrip');
  check(same(out,state.unpack(JSON.parse(j(stateful)))),'projection session roundtrip');
  const adapted={...req,...(unclipped&&docs&&q.op==='find'?{around:Number.MAX_SAFE_INTEGER}:{}),
    ...(q.limit===undefined?{}:{take:q.limit})};
  const request=tokens(protocol(docs?'doc':'source',adapted));
  const stats={request,reply:tokens(out),single:tokens(single),stateful:tokens(stateful),
    exceedsPage:Number(j(out).length>2600),savesPage:Number(j(out).length>2600&&j(single).length<=2600)};
  stats.channels=stats.request+stats.reply;
  stats.compact=stats.request+stats.single;
  stats.session=stats.request+stats.stateful;
  if(unclipped){
    const terms=[...result.values()].map(entry=>entry.end);
    const ends=terms.length?terms.every(x=>x===terms[0])?terms[0]:terms:'';
    const preserve=q.op==='find'?[single,ends]:[single,ends,a.lines];
    const [array,eol,count]=JSON.parse(j(preserve));
    const decoded=decoder()(array);
    const text=(site,i)=>site.text+(Array.isArray(eol)?eol[i]:eol);
    const rebuilt=q.op==='find'
      ? {hits:decoded.sites.map((site,i)=>[(docs?'doc/':'')+site.at[0],site.at[1],text(site,i)]),
         total:decoded.total,...(decoded.next===undefined?{}:{next:decoded.next})}
      : {from:decoded.sites[0].at[1],to:decoded.sites.at(-1).at[1],lines:count,text:decoded.sites.map(text).join('')};
    check(same(rebuilt,a)&&j(rebuilt)===j(a),'archived payload reconstruction');
    stats.legacyExactCompact=request+tokens(preserve);
  }
  stats.repage=repaged(out,adapted,start,docs);
  return stats;
}
function aggregate(list){
  const all={};
  function add(dst,o){
    for(const [k,v]of Object.entries(o)){
      if(typeof v==='number')inc(dst,k,v);
      if(v&&typeof v==='object')add(dst[k]??={},v);
    }
  }
  for(const row of list)add(all,row.counts);
  return all;
}
function compareStats(list){
  const all=aggregate(list);
  const matched={};
  for(const mode of names){
    const sameHits=list.filter(x=>x.counts[mode].exact);
    const sameBodies=sameHits.filter(x=>x.counts[mode].exactBody);
    const subset=xs=>{
      const o=aggregate(xs),t=o[mode];
      return {queries:xs.length,original:o.old?.channels??0,channels:t?.channels??0,
        compact:t?.compact??0,session:t?.session??0,referenced:t?.referenced??0,hits:o.old?.hits??0,previews:t?.previews??0};
    };
    matched[mode]={sameHits:subset(sameHits),sameBodies:subset(sameBodies)};
  }
  return {all,matched};
}
function main(){
  const result=[];
  for(const key of data(l+'registered.json').order){
    const [id,arm]=key.split('-');
    marker=key;
    const corpus=frozenFiles[arm[0]];
    const actions=get(l+key+'/events.ndjson').trim().split('\n').map(JSON.parse);
    const sessions=collectors(),projections=collectors();
    const counted=[];
    let changed=false;
    for(const [i,event] of actions.entries()){
      if(event.kind!=='request')continue;
      const q=JSON.parse(event.request);
      if(q.op==='edit'){changed=true;continue;}
      if(!['find','read'].includes(q.op))continue;
      marker=key+' request '+i;
      const reply=actions[i+1+(actions[i+1].kind==='snapshot'?1:0)].reply;
      const a=JSON.parse(reply);
      check(a.ok!==false,'original success');
      const docs=q.file?.startsWith('doc/')??false;
      check(!changed||docs,'no substituted source after editing');
      const kind=docs?'doc':'source',op=kind+'.'+q.op,files=corpus[kind];
      const base=baseline(q,a,files,docs);
      const old={
        queries:1,request:rawTokens(event.request),reply:rawTokens(reply),hits:base.result.size,
        oldLimit:Number(q.limit!==undefined),oldOffset:Number(q.offset!==undefined),
        unboundedRead:Number(q.op==='read'&&q.to===undefined),
        readPastEnd:Number(q.op==='read'&&q.to>a.to),
        omitted:q.op==='find'?a.total-a.hits.length:0,
        empty:Number(base.result.size===0),
        unlistedManual:Number(docs&&!named.has(base.file)),
        modifiedManual:Number(docs&&named.has(base.file)&&reference(base.file)!==files.get(base.file)),
        referenceOnly:Number(arm==='T'||(docs&&!named.has(base.file))),
        afterEdit:Number(changed),
        terminated:sum([...base.result.values()],v=>Number(v.end!=='')),
      };
      old.channels=old.request+old.reply;
      check(j(a)===reply,'canonical archived reply');
      const counts={old};
      for(const mode of names){
        const {values,seen}=run(mode,sessions[mode],base,files,docs,q.op==='find');
        counts[mode]=values;
        if(['cover','expand'].includes(mode)){
          counts[mode==='cover'?'samePreview':'sameFull']=projection(base,q,a,files,docs,seen,mode==='expand',projections[mode]);
        }
      }
      check(counts.cover.channels>=counts.first.channels,'cover v first');
      check(counts.expand.channels>=counts.cover.channels,'expand v cover');
      const row={id,arm,op,counts};
      result.push(row);counted.push(row);
    }
    const original=prior.rows.find(r=>r.id===id&&r.arm===arm);
    check(original!==undefined,'has prior audit');
    for(const op of ['source.find','source.read','doc.find','doc.read']){
      const earlier=aggregate(counted.filter(r=>r.op===op)).old??{};
      for(const [oldKey,newKey] of Object.entries({calls:'queries',payloadHits:'hits',requests:'request',replies:'reply'}))
        check((earlier[newKey]??0)===(original[op+'.'+oldKey]??0),'audit '+op+' '+oldKey);
    }
  }
  marker='aggregation';
  const arms={},columns=['channels','compact','session','referenced'];
  const breakdown={columns,arms:{}};
  for(const arm of ['W0','W1','T']){
    const list=result.filter(row=>row.arm===arm);
    arms[arm]={overall:compareStats(list)};
    const groups=breakdown.arms[arm]={};
    for(const op of ['source.find','source.read','doc.find','doc.read']){
      const sums=aggregate(list.filter(x=>x.op===op));
      const group=groups[op]={old:sums.old?.channels??0};
      for(const mode of ['cover','expand','full'])group[mode]=columns.map(k=>sums[mode]?.[k]??0);
    }
  }
  check(same({...hashes,arms},data(evidence+'discovery/report.json')),'public report');
  check(same(breakdown,data(evidence+'discovery/breakdown.json')),'public operation breakdown');
  console.log('Discovery replay matched '+result.length+' requests and all published counts.');
}
try {main();}
catch(err){
  console.error('Replay did not finish',marker,err.message.startsWith('check failed ')?err.message:err.name);
  process.exitCode=1;
}

// Hypothetical paging variant. Feed the exact original set of rows, allowing
// up to 40 rows per find by default or the archived number requested.
// The same row window persists across followup pages through explicit take.
// Greedy packing stops before the next row would exceed 2600 UTF-16 units.
// Supports retries on oversize singleton rows. Not the production pager.
function repaged(out,req,start,docs){
  const {sites,total,versions}=out;
  const stats={calls:0,request:0,reply:0,raisedBudget:0};
  const pack=encoder(),unpack=decoder();
  function make(rows,next){
    const files=Object.fromEntries(rows.map(s=>[s.at[0],versions[s.at[0]]]));
    return {ok:true,total,sites:rows,...(next===undefined?{}:{next}),versions:files};
  }
  function emit(query,page){
    const data=pack(page);
    check(j(data).length<=(query.limit??2600),'hypothetical compact page size');
    const decoded=unpack(JSON.parse(j(data)));
    check(same(decoded,page),'repaged lossless');
    stats.calls++;
    stats.request+=tokens(protocol(docs?'doc':'source',query));
    stats.reply+=tokens(data);
    return decoded.sites;
  }
  function segment(i,j){
    return make(sites.slice(i,j),j===sites.length?out.next:start+j);
  }
  let i=0;
  const back=[];
  do{
    const query=i?{...req,offset:start+i,...(req.find===undefined?{}:{take:(req.take??40)-i})}:req;
    let lo=i,hi=sites.length;
    while(lo<hi){
      const end=(lo+hi+1)>>1;
      if(j(pack(segment(i,end))).length<=2600)lo=end;
      else hi=end-1;
    }
    if(lo===i&&sites.length){
      const page=segment(i,i+1),required=j(pack(page)).length;
      const notice=make([{at:sites[i].at,required}],page.next);
      emit(query,notice);
      back.push(...emit({...query,limit:required},page));
      stats.raisedBudget++;
      i++;
    }else{
      back.push(...emit(query,segment(i,lo)));
      i=lo;
    }
  }while(i<sites.length);
  check(same(sites,back),'exact repaged sites');
  stats.channels=stats.request+stats.reply;
  return stats;
}
