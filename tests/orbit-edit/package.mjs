import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {webPage} from '../../src/web.mjs';
import {program,candidate} from './common.mjs';

// Package the existing ES modules as data URLs. The Three library and
// license stay in the standalone HTML and are never counted as work code.
export function pages(dir=candidate,{world=()=>program(dir),source}={}){
  const read=(...p)=>readFileSync(join(...p),'utf8');
  const root=resolve(process.env.WL_PEER_MODULES??'../speed-ref/node_modules','three');
  if(JSON.parse(read(root,'package.json')).version!=='0.180.0')throw Error('requires Three r180');
  const module=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
  const engine={imports:{'three-core':module(read(root,'build/three.core.min.js')),
    '/three/build/three.webgpu.js':module(read(root,'build/three.webgpu.min.js').replaceAll('./three.core.min.js','three-core'))}};
  const get=source??(n=>read(dir,'three',n));
  engine.imports['three-gpu']=engine.imports['/three/build/three.webgpu.js'];
  delete engine.imports['/three/build/three.webgpu.js'];
  let page=get('index.html');
  for(const name of ['controls','drive','three']){
    engine.imports[name]=module(get(name+'.mjs').replace("'/three/build/three.webgpu.js'","'three-gpu'"));
    page=page.replace("'./"+name+".mjs'","'"+name+"'");
  }
  page=page.replace("await (await fetch('./gallery.wgsl')).text()",()=>JSON.stringify(get('gallery.wgsl')))
    .replace('</head>',()=>'<!-- '+read(root,'LICENSE')+' -->\n<script type="importmap">'+JSON.stringify(engine)+'</script></head>');
  return {world:webPage(world()),three:page};
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const {world,three}=pages();
  writeFileSync(process.argv[2],world);writeFileSync(process.argv[3],three);
}
