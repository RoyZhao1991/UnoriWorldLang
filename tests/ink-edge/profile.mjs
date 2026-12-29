// From WorldLang root: node /path/to/profile.mjs 3840 /tmp/ink.json [cycles]
import assert from 'node:assert/strict'
import {readFileSync as read,writeFileSync as write,mkdtempSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
const load=f=>import(pathToFileURL(resolve(f)))
const {compile}=await load('src/compile.mjs'),{webPage}=await load('src/web.mjs'),{compactRuntime}=await load('src/release.mjs'),{launch}=await load('tests/browser.mjs')
const width=+process.argv[2],height=width*9/16,out=process.argv[3],cycles=+(process.argv[4]||2)
assert.ok([1920,3840].includes(width)&&[1,2].includes(cycles)&&out,'Expected width 1920 or 3840, a fresh path and 1 or 2 cycles')
const hash=s=>createHash('sha256').update(s).digest('hex')
const file=resolve('examples/form-order/main.wl'),report=JSON.parse(read('evidence/form-order.json'))
const c=compile(file,{portable:true,release:true,assetNotices:[read('examples/form-order/fonts/OFL.txt','utf8')]})
const actual=hash(webPage(c))
assert.deepEqual(c.diags.json(),[])
assert.equal(actual,report.release.sha256)
assert.equal(hash(read(file)),report.source.sha256)
// One-use, counted markers in this diagnostic copy only. The WebGPU
// commands, animation, foreground work and worker kernel are unchanged.
// A worker has no __row: record CPU stages of the foreground path only.
function trace(s){
  function change(a,b){
    assert.equal(s.split(a).length,2,'ambiguous marker '+a)
    s=s.replace(a,()=>b)
  }
  function before(a,b){change(a,b+'\n'+a)}
  function after(a,b){change(a,a+'\n'+b)}
  const mark=(key,t)=>"if(typeof __row!=='undefined'&&__row)__row."+key+'=performance.now()-'+t+';'
  before('async function loop(now) {',`
    let __row=null,__rows=window.__rows=[],__font=window.__font=[];
    for(const k of ['loading','loadingdone','loadingerror'])document.fonts.addEventListener(k,()=>__font.push([performance.now(),k]));
  `)
  after('async function loop(now) {\n  if (!running) return;\n  const t = performance.now();',
    '__row={now,start:t,ready:document.fonts.status,reads:[],bytes:0,upload:0};')
  before('    const drawn = frame(acc / prog.meta.tick);','__row.alpha=acc/prog.meta.tick;')
  after('    const drawn = frame(acc / prog.meta.tick);',`
    __row.cpu=performance.now()-t;
    const {beat,degree,status,fault}=wl.io.state().outputs;
    const info=wl.io.imprint('figure');
    Object.assign(__row,{beat,degree,status,fault,progress:info.progress,text:info.text,readsTotal:info.reads,hits:info.cacheHits,
      end:performance.now(),uniforms:Array.from(prog.f32.subarray(prog.meta.layout.uniforms.addr>>2,(prog.meta.layout.uniforms.addr>>2)+12))});
    __rows.push(__row);__row=null;
  `)
  before('const ink=sample(el,b.count,b.field||b.profile?inkProfile:null,','let __start=performance.now();')
  before('      publishField(s,ink);',`
    if(__row)__row.reads.push({name:b.name,text:el.textContent,hit:!!ink.cached,prefetched:!!ink.preparedField,sample:performance.now()-__start,status:ink.status});
    __start=performance.now();`)
  after('      publishField(s,ink);',mark('expand','__start')+'__start=performance.now();')
  before('      s.clusters=ink.status===1?ink.clusters:0;',mark('retarget','__start'))
  before('const map=matchInk(points,ink.points,{beforeText:text,afterText,aspect});','const __m=performance.now();')
  after('const map=matchInk(points,ink.points,{beforeText:text,afterText,aspect});',mark('match','__m'))
  before("ctx.font=style.fontStyle+' '","const __draw=performance.now();")
  before('const mask=ctx.getImageData(0,0,w,h).data;',mark('draw','__draw')+'const __read=performance.now();')
  after('const mask=ctx.getImageData(0,0,w,h).data;',mark('readPixels','__read')+'const __mass=performance.now();')
  before('if(side)sampleBands(mask,w,h,columns,ink,out.points,total);',mark('mass','__mass')+'const __bands=performance.now();')
  before('const attributes=profile(mask,w,h,out.points,out.grid);',mark('bands','__bands')+'const __dist=performance.now();')
  after('const attributes=profile(mask,w,h,out.points,out.grid);',mark('distance','__dist'))
  before('dev.queue.writeBuffer(fieldBuffer,base*16+span.first*4,span.data,span.first,span.length);','const __u=performance.now();')
  after('dev.queue.writeBuffer(fieldBuffer,base*16+span.first*4,span.data,span.first,span.length);',
      'if(__row){__row.upload+=performance.now()-__u;__row.bytes+=span.length*4;}')
  before('    draw(true);\n    const area=stage.getBoundingClientRect();','const __prep=performance.now();')
  after('    draw(true);\n    const area=stage.getBoundingClientRect();',mark('layout','__prep'))
  before('    return view(alpha,w,h);',mark('prepare','__prep'))
  before('    const drawn = frame(acc / prog.meta.tick);','__row.tick=performance.now()-t;')
  before('  const morph=prog.sections.detail?.request();','const __r=performance.now();')
  before('  return !!drawn;',mark('submit','__r'))
  before('  function publishField(s,ink){','const __signals=window.__signals=[];')
  before('      publishField(s,ink);','__signals.push([performance.now(),b.name,el.textContent,style.fontVariantNumeric,s.scope,fonts.status,fontEpoch,profileEpoch,r.width,r.height,s.generation,prog.story.generation]);')
  return compactRuntime(s)
}
const html=webPage(c,undefined,{minify:trace})
const dir=mkdtempSync(join(tmpdir(),'wl-font-profile-')),page=join(dir,'probe.html')
write(page,html)
let b
try{
  b=await launch({width,height,developer:false})
  const p=await b.page('about:blank')
  await p.cdp('Network.enable')
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0})
  await p.cdp('Page.navigate',{url:pathToFileURL(page).href})
  await p.ready(45000)
  const result=await p.ev(`new Promise(resolve=>{
    const run=()=>{
      if(__rows.length&&__rows.at(-1).now-__rows[0].now>=${24000*cycles}){
        const canvas=document.querySelector('canvas')
        resolve({size:[canvas.width,canvas.height],browser:navigator.userAgent,issues:wl.io.diagnose(),events:__font,signals:window.__signals,rows:__rows})
      }else requestAnimationFrame(run)
    };run()
  })`,90000)
  assert.deepEqual(p.errors(),[])
  assert.deepEqual(result.size,[width,height])
  assert.deepEqual(result.issues,[])
  assert.ok(result.rows.every(r=>!r.status&&!r.fault&&r.text===String(r.degree)&&r.reads.every(x=>x.status===1)))
  write(out,JSON.stringify({release:actual,instrumented:hash(html),utc:new Date().toISOString(),...result},(_,v)=>typeof v==='number'?+v.toFixed(4):v),{flag:'wx'})
  console.log(result.size,result.rows.length,result.rows.filter(r=>r.reads.length).length,result.events.length)
}finally{await b?.close();rmSync(dir,{recursive:true,force:true})}
