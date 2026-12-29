// Reconstruct only read/find operations using the sealed inputs. Validate
// every returned line, column, digest and preview without exposing the corpus.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {sourceQuery,sourceSites,revision} from '../../../../src/source-query.mjs';
import {compactPages} from '../../../../src/compact-pages.mjs';
import {reader} from '../../../compact-reader.mjs';

const {F,L}=process.env;
assert.ok(F&&L,'F and L must point at the frozen corpus and sealed logs');
const read=file=>readFileSync(file,'utf8'),load=file=>JSON.parse(read(file));
const f=path=>join(F,path);
const manifest=load(f('evidence/optimization-24h/trials/manifest.json'));
const frozen=load(f('trial-lock.json')).record;
const enc=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const cache=new Map(),j=JSON.stringify;
const cost=raw=>{
  if(!cache.has(raw))cache.set(raw,enc.encode(raw+'\n').length);
  return cache.get(raw);
};
const hash=text=>createHash('sha256').update(text).digest('hex');
function corpus(arm){
  const key=arm==='T'?'three':'world',prefix=manifest.input[key]+'/';
  const source=new Map(),docs=new Map();
  for(const name of Object.keys(manifest.sha256).filter(s=>s.startsWith(prefix)).sort()){
    const text=read(f(name));
    assert.equal(hash(text),manifest.sha256[name]);
    source.set(name.slice(prefix.length),text);
  }
  for(const name of Object.keys(frozen.references[key]).sort()){
    const file=frozen.references[key][name],text=read(f(file));
    assert.equal(hash(text),frozen.files[file]);
    docs.set(name,text);
  }
  return {source,docs};
}
const programs={W:corpus('W'),T:corpus('T')};
const lane=()=>({calls:0,request:0,reply:0,rows:0,extra:0,previews:0,notices:0});
const counts=()=>Object.fromEntries(['source.find','source.read','docs.find','docs.read'].map(op=>[op,lane()]));
function state(compact,reuse,preview){
  const api={pack:compact?compactPages(reuse):null,expand:reader()};
  return {source:api,docs:api,preview,bins:counts()};
}
const noEnd=s=>s.replace(/\r?\n$/u,'');
function request(params,files,docs,offset,goal,budget,env,stats,handle){
  const req={...params,...(offset>0&&{offset}),...(goal&&{take:goal-offset}),...(budget&&{limit:budget})};
  const ask=docs?{docs:req}:req;
  const q=sourceQuery(req,docs?64:undefined);
  const wire=sourceSites(q,files,undefined,env.pack);
  const page=env.expand(JSON.parse(j(wire)));
  assert.ok(wire.ok);
  assert.ok(j(wire).length<=q.limit);
  assert.deepEqual(new Set(Object.keys(page.versions)),new Set(page.sites.map(s=>s.at[0])));
  for(const [path,digest]of Object.entries(page.versions))assert.equal(digest,revision(files.get(path)));
  stats.calls++;stats.request+=cost(j(ask));stats.reply+=cost(j(wire));
  for(const [index,row] of page.sites.entries()){
    if(row.required!==undefined){
      assert.ok(!budget&&row.required>q.limit);
      stats.notices++;
      const at=offset+index;
      const retry=request(params,files,docs,at,at+1,row.required,env,stats,handle);
      assert.equal(retry.sites.length,1);
      assert.deepEqual(retry.sites[0].at,row.at);
    }else handle(row);
  }
  return page;
}
const rows=[];
for(const key of load(join(L,'registered.json')).order){
  const [id,arm]=key.split('-');
  const files=programs[arm[0]];
  const events=read(join(L,key,'events.ndjson')).trim().split('\n').map(JSON.parse);
  const channels={plain:state(false,false,false),compact:state(true,false,false),reuse:state(true,true,false),
    preview:state(true,true,true)};
  const old=counts();
  let edited=false;
  for(const [i,event] of events.entries()){
    if(event.kind!=='request')continue;
    const q=JSON.parse(event.request);
    if(q.op==='edit')edited=true;
    if(q.op!=='find'&&q.op!=='read')continue;
    const raw=events[i+1+(events[i+1].kind==='snapshot'?1:0)].reply;
    const a=JSON.parse(raw);
    const docs=q.file?.startsWith('doc/')??false;
    assert.ok(!edited||docs);
    const kind=docs?'docs':'source',op=kind+'.'+q.op;
    const name=docs?q.file.slice(4):q.file;
    const original=q.op==='find'?a.hits.map(([path,n,text])=>[docs?path.slice(4):path,n,noEnd(text)]):
      a.text.split(/(?<=\n)/).map((text,k)=>[name,a.from+k,noEnd(text)]);
    const start=q.offset??0,goal=q.op==='find'?start+(q.limit??40):0;
    old[op].request+=cost(event.request);old[op].reply+=cost(raw);
    old[op].calls++;old[op].rows+=original.length;
    for(const lane of Object.values(channels)){
      const stats=lane.bins[op];
      const words=q.op!=='find'?[]:Array.isArray(q.query)?q.query:[q.query];
      const params=q.op==='find'?{find:q.query,...(name!==undefined&&{file:name}),...(docs&&!lane.preview&&{full:true})}:
        {lines:[name,q.from??1,q.to??Number.MAX_SAFE_INTEGER]};
      let offset=start,n=0;
      const handle=site=>{
        const [path,line,column]=site.at;
        const check=original[n++];
        if(!check){
          assert.ok(n===original.length+1&&path===name&&column===1&&files[kind].get(path).endsWith('\n'));
          assert.ok(site.text===''&&q.op==='read'&&line===a.to+1);
          stats.extra++;return;
        }
        assert.ok(path===check[0]&&line===check[1]);
        const body=check[2];
        const first=words.length?Math.min(...words.map(s=>body.indexOf(s)).filter(i=>i>=0)):0;
        assert.equal(column,first+1);
        const pos=(site.from??1)-1;
        assert.ok(site.text===body.slice(pos,pos+site.text.length));
        if(site.from===undefined)assert.ok(site.text===body);
        else{
          assert.ok(docs&&lane.preview&&site.length===body.length&&words.length);
          const end=Math.max(...words.filter(s=>body.includes(s)).map(s=>body.lastIndexOf(s)+s.length));
          const stop=pos+site.text.length;
          assert.ok(pos>=0&&pos<=Math.max(first-64,0)&&stop>=Math.min(end+64,body.length)&&stop<=body.length);
          const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(body);
          assert.equal(segments.containing(pos).index,pos);
          assert.ok(stop===body.length||segments.containing(stop).index===stop);
          stats.previews++;
        }
        stats.rows++;
      };
      do{
        const page=request(params,files[kind],docs,offset,goal,null,lane[kind],stats,handle);
        if(!page.next||goal&&page.next>=goal)break;
        assert.ok(page.next>offset);
        offset=page.next;
      }while(true);
      assert.ok(n>=original.length);
    }
  }
  const out={id,arm,old};
  for(const [key,lane] of Object.entries(channels))out[key]=lane.bins;
  rows.push(out);
}
for(const arm of ['W0','W1','T']){
  for(const key of ['old','plain','compact','reuse','preview']){
    const total=lane();
    for(const row of rows.filter(v=>v.arm===arm))for(const data of Object.values(row[key]))
      for(const field of Object.keys(total))total[field]+=data[field];
    console.log(arm,key,total.request+total.reply,total.calls,total.rows,total.extra,total.previews,total.notices);
  }
}
const report={encoding:'o200k_base',rows};
if(process.argv[2])writeFileSync(process.argv[2],j(report)+'\n',{flag:'wx'});
else assert.deepEqual(report,load(new URL('../../../../evidence/optimization-24h/revision/transport.json',import.meta.url)));
