// Search the installed reference, independent of any current project.
// The request can narrow the list, never supply a path for the host to open.
import {readFileSync} from 'node:fs';
import {sourceQuery,sourceSites} from './source-query.mjs';

const names=['LANGUAGE.md','AI-GUIDE.md','UNIVERSE.md','SPATIAL.md','MATERIALS.md',
  'CINEMA.md','CHARTS.md','SELECTION.md','EQUATION.zh-CN.md','NETWORK.zh-CN.md'];
export function manual(query,compact){
  if(query===undefined)return {ok:true,files:[...names]};
  const q=sourceQuery(typeof query==='string'||Array.isArray(query)?{find:query}:query,64);
  const files=new Map();
  for(const name of names)if(q.file===undefined||q.file===name)
    files.set(name,readFileSync(new URL('../docs/'+name,import.meta.url),'utf8'));
  return sourceSites(q,files,{ok:true},compact);
}
