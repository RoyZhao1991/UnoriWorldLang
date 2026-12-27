import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT,build,mem,src} from './util.mjs';
import {launch} from './browser.mjs';

export async function harness(t){
  const dir=mkdtempSync(join(tmpdir(),'wl-compute-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:180,developer:false});
  t.after(()=>b.close());
  let k=0;
  return async (code,run,release=false)=>{
    const file=join(dir,'case'+(k++)+'.html'),opts={portable:true,release};
    // Full scenes already declare a camera. Only snippets use build(),
    // which supplies a default view at the end of the compilation unit.
    const c=typeof code?.source==='string'?compile(mem,{...src(code.source),...opts}):code instanceof URL?compile(code.pathname,opts):/^\d{2}\.\d{2}$/.test(code)?compile(join(ROOT,'acceptance',code.slice(0,2),code+'.wl'),opts):typeof code==='number'?compile(join(ROOT,'acceptance/01/01.0'+code+'.wl'),opts):build(code,opts);
    writeFileSync(file,webPage(c));
    const p=await b.page(pathToFileURL(file).href+(release?'?size=320x180':'?manual=1&size=320x180'));
    try{
      await p.ready();
      const read=name=>p.ev(`wl.world.compute.read("${name}").then(a=>Array.from(a))`);
      await run(p,read);
      assert.deepEqual(p.errors(),[]);
    }catch(e){console.error(p.errors().slice(0,2));throw e;}
    finally{await p.close();}
  };
}
