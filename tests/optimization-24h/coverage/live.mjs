// Active rich text, independent platform font verification and no network.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';
import {root,repo,read,load,sha,manifest,patch} from './support.mjs';
import {fingerprint} from '../glyph/integrated-source.mjs';
const summary=JSON.parse(gunzipSync(readFileSync(join(root,'checks.json.gz'))));
assert.equal(summary.control,manifest.next);
assert.equal(summary.probe,fingerprint(join(root,'probe')));
assert.equal(summary.patch,sha(readFileSync(patch)));
const {compile}=await load('next/src/compile.mjs');
const {webPage:old}=await load('next/src/web.mjs');
const {webPage:page}=await load('probe/src/web.mjs');
const {launch}=await load('base/src/chrome.mjs');
const {packageCoverage}=await load('probe/src/package-coverage.mjs');
const examples=join(repo,'examples');
const file=join(examples,'glyphs/main.wl'),source=read('flow.wl').toString();
const results={source:sha(source),patch:summary.patch,node:process.version,programs:[],runs:[],
  fonts:['form-order/fonts/UnoriSans02-B','shore-power/fonts/UnoriSans02-C'].map(id=>sha(readFileSync(join(examples,id+'.woff2'))))};
const options={portable:true,readFile:p=>p===file?source:readFileSync(p,'utf8'),
  assetNotices:['form-order','shore-power'].map(p=>readFileSync(join(examples,p,'fonts/OFL.txt'),'utf8'))};
for(const release of [false,true]){
  const c=compile(file,{...options,release});
  assert.deepEqual(c.diags.json(),[]);
  const packed=packageCoverage(c.meta.presentation.fonts);
  assert.deepEqual(packed.ids,[0,1,1]);
  assert.ok(packed.maps.every(m=>m.status==='known'));
  const urls={},paths=[];
  for(const [id,web] of [['base',old],['next',page]]){
    const html=web(c),path=join(root,'coverage-'+id+'-'+(release?'ship':'trace')+'.html');
    const meta={id,release,html:sha(html),wasm:sha(c.wasm),bytes:Buffer.byteLength(html)};
    console.log(meta);
    results.programs.push(meta);
    writeFileSync(path,html,{flag:'wx'});paths.push(path);
    urls[id]=pathToFileURL(path).href+(release?'':'?manual=1');
  }
  const steps=[['start'],['set','岸'],['save','saved'],['jump','second'],['set','光'],['set','形'],['restore','saved'],['set','形']];
  for(const width of [1920,3840])for(const id of ['base','next']){
    const b=await launch({width,height:width*9/16,developer:false});
    try{
      const p=await b.page('about:blank');
      await p.cdp('Network.enable');
      await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
      await p.cdp('Page.navigate',{url:urls[id]});await p.ready(30000);
      await p.ev('document.fonts.ready.then(()=>true)');
      const dims=await p.ev('[innerWidth,innerHeight,devicePixelRatio]');
      assert.deepEqual(dims,[width,width*9/16,1]);
      const platform=await p.ev('navigator.userAgent');
      await p.cdp('DOM.enable');await p.cdp('CSS.enable');
      const rootId=(await p.cdp('DOM.getDocument')).root.nodeId;
      const rows=[];
      for(const [i,[action,value]] of steps.entries()){
        const probe=async(i,action,value)=>{
          const wait=()=>new Promise(r=>requestAnimationFrame(r));
          if(action!=='start'){
            const {generation,branch,revision}=wl.io.state();
            const extra=action==='set'?{changes:{label:value}}:{key:value};
            const reply=wl.io.command({generation,branch,revision,id:'step-'+i,expires:Date.now()+30000,source:'user',action,...extra});
            if(reply.status!=='applied')throw Error(reply.reason);
          }
          if(wl.frame){wl.step(1);wl.frame(0);}else{await wait();await wait();}
          await document.fonts.ready;
          const current=()=>JSON.stringify([wl.io.state().chapter,wl.io.state().revision,wl.io.state().values.label,
            document.querySelector('[data-id=reading]').textContent,document.querySelector('[data-id=plain]').textContent]);
          const before=current();
          const report=wl.io.glyphCoverage?.()??[];
          if(report.some(g=>!g.object))throw Error('unidentified text');
          const glyphs=report.filter(g=>g.object==='reading');
          const warnings=wl.io.diagnose().filter(g=>g.code==='MISSING_GLYPH');
          const issues=warnings.filter(g=>g.object==='reading');
          const plain={text:document.querySelector('[data-id=plain]').textContent,
            row:report.find(g=>g.object==='plain'),issues:warnings.filter(g=>g.object==='plain')};
          if(current()!==before)throw Error('diagnostic affected state');
          const {chapter,values}=wl.io.state();
          return {chapter,text:values.label,display:document.querySelector('[data-id=reading]').textContent,glyphs,issues,plain};
        };
        const step=await p.ev('('+probe+')('+i+','+JSON.stringify(action)+','+JSON.stringify(value)+')');
        const fonts={};
        for(const name of ['caption','body','extra','system','accent','plain']){
          const selector=name==='plain'?'[data-id=plain] p':'[data-id=reading] [data-run='+name+']';
          const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:rootId,selector});
          fonts[name]=(await p.cdp('CSS.getPlatformFontsForNode',{nodeId})).fonts;
          assert.ok(fonts[name].length);
        }
        const rec={i,action,...step,fonts};
        console.log(release,width,id,i,step.chapter,step.text,step.issues.map(x=>x.run),step.glyphs.map(x=>x.glyphs[0]?.status));
        rows.push(rec);
        if(id==='next'){
          const ref=results.runs.find(r=>r.release===release&&r.width===width&&r.id==='base').rows[i];
          for(const k of ['chapter','text','display','fonts'])assert.deepEqual(rec[k],ref[k],k);
          const {plain}=step;
          assert.equal(plain.text,ref.plain.text);assert.equal(plain.text,step.text);
          assert.equal(plain.row.kind,'binding');assert.deepEqual(plain.row.bindings,['values.label']);
          const custom=fonts.plain.every(f=>f.isCustomFont);
          assert.equal(plain.row.glyphs[0].status,custom?'mapped':'missing');
          assert.equal(plain.issues.length,custom?0:1);
          if(!custom)assert.deepEqual(plain.issues[0].bindings,['values.label']);
          const weight=step.chapter==='first'?500:550;
          const missing=step.text==='光'||step.text==='岸'&&weight===500;
          const expected=missing?['body','caption']:['body'];
          assert.deepEqual(step.issues.map(x=>x.run).sort(),expected);
          assert.deepEqual(step.glyphs.map(x=>x.glyphs[0].status),[missing?'missing':'mapped','missing','fallback','unknown','unknown']);
          assert.ok(fonts.body.every(f=>!f.isCustomFont)&&fonts.system.every(f=>!f.isCustomFont));
          assert.ok(fonts.extra.every(f=>f.isCustomFont&&f.postScriptName==='UnoriSans02-C'));
          assert.ok(fonts.caption.every(f=>missing?!f.isCustomFont:f.isCustomFont&&f.postScriptName==='UnoriSans02-'+(weight===500?'B':'C')));
          for(const d of step.issues){
            assert.equal(d.object,'reading');assert.equal(d.font,'Unori Sans 02');
            assert.equal(d.weight,weight);assert.equal(d.faceWeight,weight);
            assert.equal(d.kind,d.run==='body'?'text':'binding');
            assert.deepEqual(d.bindings,d.run==='body'?[]:['values.label']);
            assert.deepEqual(d.missing,[d.run==='body'?'光':step.text]);
            assert.equal(d.platformFallback,'unverified');
            assert.deepEqual(d.points,['U+'+d.missing[0].codePointAt(0).toString(16).toUpperCase()]);
            assert.equal(d.evidence[0].attempts[0].source,'cmap');
          }
        }
      }
      assert.deepEqual(p.errors(),[]);
      results.runs.push({release,id,width,dims,platform,rows});
    }finally{await b.close();}
  }
  for(const path of paths)unlinkSync(path);
}
writeFileSync(join(root,'active.json.gz'),gzipSync(JSON.stringify(results),{level:9}),{flag:'wx'});
