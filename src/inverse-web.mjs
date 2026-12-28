// Link whole compiler-owned modules for the optional dynamic-map backend.
// There is no WGSL parsing, HTML-time eval, or user source in the module
// graph. Program constants and state addresses stay in Wasm metadata.
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');

function linked(path,imports){
  const names=[];
  const body=read(path).replace(/^import \{([\w, ]+)\} from '([^']+)';$/gm,(_,symbols,dep)=>{
    if(!Object.hasOwn(imports,dep))throw Error('Unexpected inverse import '+dep);
    return 'const {'+symbols+'}='+imports[dep]+';';
  }).replace(/^export ((?:async )?function|const) (\w+)/gm,(_,kind,name)=>{
    names.push(name);return kind+' '+name;
  });
  if(/^import |^export /m.test(body))throw Error('Unlinked inverse module '+path);
  return '(()=>{\n'+body+'\nreturn {'+names.join(',')+'};\n})()';
}

export function browserBuilder(sources){
  if(!sources.length||sources.some(s=>!s.startsWith('function bind(')))throw TypeError('Missing compiled equation');
  const bounds=linked('./equation-bounds.mjs',{});
  const isolation=linked('./equation-isolation.mjs',{'./equation-bounds.mjs':'ops'});
  const index=linked('./equation-index.mjs',{});
  const transform=linked('./equation-transform.mjs',{});
  const atlas=linked('./equation-atlas.mjs',{'./equation-index.mjs':'pack','./equation-isolation.mjs':'isolation',
    './equation-transform.mjs':'transform'});
  const pool=linked('../runtime/inverse-pool.js',{});
  return [pool+'.mapBuilder(function kernel(){','const ops='+bounds+';','const isolation='+isolation+';',
    'const pack='+index+';','const transform='+transform+';',
    'const {fitMap,fitRange,joinRanges}='+atlas+';','const bind=['+sources.join(',')+'];',
    'return {whole:(i,values,domain,config)=>fitMap(bind[i](ops,values),domain,config,false).atlas,',
    'piece:(i,values,domain,config,first,end)=>fitRange(bind[i](ops,values),domain,config,first,end),',
    'join:(parts,config)=>joinRanges(parts,config).atlas};',
    '})'].join('\n');
}

export function liveWorld(sources){
  // Use the ordinary compute module for the actual dispatch. Only programs
  // with a state-dependent map need the chart generator or change tracking.
  const adapter=linked('../runtime/inverse.js',{});
  const world=linked('../runtime/world.js',{});
  return 'const {mountWorld,worldBudget}=((createCompute)=>'+world+')('+
    '(...args)=>'+adapter+'.liveCompute(createCompute,'+browserBuilder(sources)+')(...args));';
}
