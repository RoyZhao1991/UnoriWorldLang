// Exercise the actual exported files without debug globals or a server.
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {launch} from '../../../src/chrome.mjs';
const [dir,out]=process.argv.slice(2);
const hash=data=>createHash('sha256').update(data).digest('hex');
const packages=[
  {name:'形态与秩序',id:'form-order',runs:['shape','order','value'],target:'figure',
    actions:[['quartz','finish',2],['field-contact','gap',true],['wave','finish',3],
      ['field-contact','gap',false],['alloy','finish',1],['auto','finish',0]]},
  {name:'岸电接点',id:'shore-power',runs:['hot'],target:'dial',
    actions:[['field-coating','isolate',true],['field-gap','release',true],['field-coating','isolate',false],
      ['field-gap','release',false],['field-sourceV','voltage',0],['field-sourceV','voltage',36],['field-move','slide',74]]}
];
const widths=[1920,3840];
const sample=async(target,runs)=>{
  await document.fonts.ready;
  const wait=()=>new Promise(ok=>requestAnimationFrame(ok));
  await wait();await wait();
  const canvas=document.querySelector('canvas');
  const {values,outputs:o}=wl.io.state();
  const {status,text,points,field,reads}=wl.io.imprint(target);
  const texts=runs.map(name=>document.querySelector('[data-run="'+name+'"]').textContent);
  const issues=wl.io.diagnose().map(x=>[x.code,x.object,x.run]);
  const table=wl.io.glyphCoverage();
  const covered=table.filter(row=>runs.includes(row.run)).map(row=>({
    id:row.run,status:row.glyphs.map(g=>g.status),weight:row.faceWeight
  }));
  const {degree,beat,note,updates,area,fault,mode,reference,active,amperes}=o;
  return {width:canvas.width,height:canvas.height,css:[innerWidth,innerHeight,devicePixelRatio],
    values,degree,beat,note,updates,area,fault,mode,reference,active,amperes,status:o.status,
    texts,ink:{status,text,points,field,reads},covered,issues,debug:!!wl.prog};
};
async function actualFonts(p,runs){
  const {root}=await p.cdp('DOM.getDocument');
  const ids=[];
  for(const id of runs){
    const selector='[data-run="'+id+'"]';
    const {nodeId}=await p.cdp('DOM.querySelector',{nodeId:root.nodeId,selector});
    assert.ok(nodeId,selector);
    const list=(await p.cdp('CSS.getPlatformFontsForNode',{nodeId})).fonts;
    const active=list.filter(f=>f.glyphCount);
    ids.push(active.map(f=>[f.isCustomFont,f.postScriptName,f.glyphCount]));
  }
  return ids;
}
async function visit(spec,width){
  const height=width*9/16;
  const {name,id,runs,target,actions}=spec;
  const file=resolve(dir,name+'.html');
  const html=readFileSync(file);
  const b=await launch({width,height,developer:false});
  const rows=[];
  try{
    const p=await b.page('about:blank');
    await p.cdp('Network.enable');
    await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
    await p.ready(45000);
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
    const platform=await p.ev('navigator.userAgent');
    await p.cdp('DOM.enable');await p.cdp('CSS.enable');
    for(const [key,prop,value]of [['start'],...actions]){
      if(key!=='start'){
        const change=(key,value)=>{
          let item=document.getElementById(key)??document.querySelector('[data-id="'+key+'"]');
          if(!item)throw Error('missing control '+key);
          if(item.type==='range'||item.type==='number'){
            item.value=String(value);
            item.dispatchEvent(new Event('input',{bubbles:true}));
            item.dispatchEvent(new Event('change',{bubbles:true}));
          }else{
            item=item.querySelector('button')??item;
            item.click();
          }
        };
        await p.ev('('+change+')('+JSON.stringify(key)+','+JSON.stringify(value)+')');
        assert.ok(await p.until('wl.io.state().values.'+prop+'==='+JSON.stringify(value)),key);
      }
      const row=await p.ev('('+sample+')('+JSON.stringify(target)+','+JSON.stringify(runs)+')');
      row.faces=await actualFonts(p,runs);
      console.log(width,id,key,row.texts,row.ink.status,row.issues);
      rows.push(row);
      if(key==='start'&&width===1920&&process.env.WL_RELEASE_SHOTS)
        await p.shot(join(process.env.WL_RELEASE_SHOTS,id+'.png'));
    }
    assert.deepEqual(p.errors(),[]);
    return {width,id,platform,rows,sha256:hash(html),bytes:html.length};
  }finally{await b.close();}
}
function verify(spec,capture,width){
  const {id,runs,actions}=spec,{rows}=capture;
  const form=id==='form-order';
  assert.deepEqual([capture.width,capture.id,rows.length],[width,id,1+actions.length]);
  for(const [index,row] of rows.entries()){
    assert.equal(row.debug,false);
    assert.deepEqual(row.css,[width,width*9/16,1]);
    assert.deepEqual([row.width,row.height],[width,width*9/16]);
    if(index){
      const [,prop,v]=actions[index-1];
      assert.equal(row.values[prop],v);
    }
    assert.deepEqual(row.issues,[]);
    assert.equal(row.status,0);
    assert.equal(row.ink.text,String(row.degree));
    assert.deepEqual(row.texts,form?['形','序',String(row.degree)]:[String(row.degree)]);
    assert.deepEqual([row.ink.status,row.ink.points,row.ink.field],[1,form?12288:4096,form?768:512]);
    assert.ok(row.ink.reads>0);
    assert.equal(row.covered.length,runs.length);
    for(const run of runs){
      const coverage=row.covered.find(c=>c.id===run);
      assert.ok(coverage&&coverage.weight===550&&coverage.status.length&&coverage.status.every(t=>t==='mapped'),
        JSON.stringify(row.covered));
    }
    assert.equal(row.faces.length,runs.length);
    for(const list of row.faces)
      assert.ok(list.length&&list.every(([custom,name,count])=>custom&&count>0&&name==='UnoriSans02-C'),JSON.stringify(list));
    if(form){
      assert.equal(row.fault,false);assert.ok(row.beat>0&&row.reference<0);
      assert.equal(row.area>0,!row.values.gap);
    }else{
      assert.ok(row.updates>0);
      const {release,isolate,voltage}=row.values;
      assert.equal(row.area>0,!release);
      assert.equal(row.note,release?2:isolate?1:voltage===0?3:0);
      assert.equal(row.amperes>0,row.note===0);
    }
  }
}
const archive=dir==='audit'?JSON.parse(gunzipSync(readFileSync(out))):[];
let i=0;
for(const width of widths)for(const spec of packages){
  if(dir!=='audit')archive.push(await visit(spec,width));
  const item=archive[i++];
  if(width!==widths[0])assert.equal(item.sha256,archive.find(x=>x.id===spec.id).sha256);
  verify(spec,item,width);
}
assert.equal(archive.length,i);
if(dir!=='audit')writeFileSync(out,gzipSync(JSON.stringify(archive)),{flag:'wx'});
console.log(i+' offline releases, '+archive.reduce((s,r)=>s+r.rows.length,0)+' states');
