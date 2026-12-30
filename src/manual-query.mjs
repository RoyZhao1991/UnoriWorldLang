// Search the installed reference, independent of any current project.
// The request can narrow the list, never supply a path for the host to open.
import {readFileSync} from 'node:fs';
import {page,sourceQuery,sourceSites} from './source-query.mjs';
import {libraryApi,libraryRecords} from './library-api.mjs';

const names=['LANGUAGE.md','AI-GUIDE.md','UNIVERSE.md','SPATIAL.md','MATERIALS.md',
  'CINEMA.md','CHARTS.md','SELECTION.md','EQUATION.zh-CN.md','NETWORK.zh-CN.md'];
export function manual(query,compact){
  if(query===undefined)return {ok:true,files:[...names]};
  if(query&&Object.hasOwn(query,'api'))return libraryApi(query);
  if(query&&Object.hasOwn(query,'lookup'))return lookup(query);
  const q=sourceQuery(typeof query==='string'||Array.isArray(query)?{find:query}:query,64);
  const files=new Map();
  for(const name of names)if(q.file===undefined||q.file===name)
    files.set(name,readFileSync(new URL('../docs/'+name,import.meta.url),'utf8'));
  return sourceSites(q,files,{ok:true},compact);
}

// Only explicitly indexed blocks from the installed reference. A stray
// keyword in prose or a failed search never turns into an example.
export function examples(){
  return ['LANGUAGE.md','EQUATION.zh-CN.md'].flatMap(indexedExamples);
}
function indexedExamples(file){
  const lines=readFileSync(new URL('../docs/'+file,import.meta.url),'utf8').split(/\r?\n/);
  const records=[];
  for(let i=0;i<lines.length;i++){
    const marker=/^<!-- wl lookup: (.+) -->$/.exec(lines[i]);
    if(!marker)continue;
    const keys=marker[1].split(',').map(t=>t.trim());
    const start=i+2,stop=lines.indexOf('```',start);
    if(lines[i+1]!=='```wl'||stop<=start||keys.some(k=>!k))
      throw Error('invalid example at '+file+':'+(i+1));
    records.push({keys,at:[file,start+1],code:lines.slice(start,stop).join('\n')});
    i=stop;
  }
  return records;
}

function lookup({lookup,...options}){
  if(Object.keys(options).some(k=>!['offset','take','limit'].includes(k)))
    throw Error('expected {lookup: name or list, offset?, take?, limit?}');
  const q=sourceQuery({find:lookup,...options});
  const terms=q.terms.map(t=>t.trim().replace(/^(@?[A-Za-z_]\w*)\($/,'$1'));
  const names=new Set(terms);
  const {records,found}=libraryRecords([...names].filter(t=>/^[A-Za-z_]\w*$/.test(t)));
  for(const {keys,at,code} of examples()){
    const matched=keys.filter(k=>names.has(k));
    if(!matched.length)continue;
    for(const k of matched)found.add(k);
    records.push({role:'example',at,matched,code});
  }
  const missing=q.terms.filter((_,i)=>!found.has(terms[i]));
  return page(q,missing.length?{ok:true,missing}:{ok:true},records,r=>r);
}
