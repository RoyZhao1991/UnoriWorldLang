// Independent public protocol host. The supplied plans are saved AI responses, not a recognizer.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {balanceGraph,compileBackground} from './component.mjs';
import {launch} from '../../src/chrome.mjs';
export async function play(page,plan,{images,pause=0}={}){
  const state=()=>page.ev('wl.io.state()');
  const results=[],links=[];
  let seq=0;
  const packet=async (args,source='ai')=>{
    const {branch,generation,revision}=await state();
    return {branch,generation,revision,id:'host-'+(++seq),source,expires:Date.now()+20000,...args};
  };
  const issue=async m=>page.ev('wl.io.command('+JSON.stringify(m)+')');
  const capabilities=await page.ev('wl.io.describe().capabilities');
  if(images)mkdirSync(images,{recursive:true});
  // The independent QA host represents the user who explicitly authorizes this replay.
  for(const [i,{utterance,steps}] of plan.entries()){
    const start=performance.now(),replies=[];
    let compileMs=0;
    for(const op of steps){
      const permission=op.action==='generate'?'extend':op.action;
      const keys=op.action==='set'?Object.keys(op.changes):[permission];
      for(const key of keys)if(!(await state()).grants.includes(key)){
        const granted=await issue(await packet({action:'grant',key},'user'));
        if(granted.status!=='applied')throw Error(JSON.stringify(granted));
      }
      let reply;
      if(op.action==='generate'){
        const {source,...params}=balanceGraph(op.nodes),ticket=await packet(params);
        const a=performance.now(),result=await compileBackground(source);compileMs=performance.now()-a;
        reply=await page.ev('wl.io.extend('+JSON.stringify({...ticket,module:result.module})+')');
        links.push({source,bindings:params.bindings,certificates:result.certificates});
      }else{
        const units=Object.fromEntries(keys.map(k=>[k,capabilities.controls[k]?.unit]));
        const changes=op.changes&&Object.fromEntries(Object.entries(op.changes).map(([key,val])=>[key,
          units[key]==='%'&&typeof val==='string'&&val.endsWith('%')?val.slice(0,-1):val]));
        reply=await issue(await packet({...op,changes,units}));
      }
      replies.push(reply);if(reply.status!=='applied')break;
    }
    const submittedMs=performance.now()-start;
    await page.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
    const nextPaintOpportunityMs=performance.now()-start;
    const s=await state(),v=s.values,text=await page.ev('document.querySelector(".screen").innerText');
    const expected=[v.zoom>1,v.explode===1&&s.outputs.front[2]>1.5,v.isolate===2,s.totals.profit==='300'&&s.totals.delta==='-200',
      s.compare?.base.profit==='500'&&s.compare?.target.profit==='300'&&text.includes('500')&&text.includes('300'),
      s.chapter==='product'&&v.isolate===0&&v.zoom===1&&!s.paused,
      await page.ev('wl.io.extension().output?.count===3 && ["1500","300","1200"].every(n=>document.querySelector(".extension").textContent.includes(n+" 万元"))')];
    const ok=!!expected[i]&&replies.length===steps.length&&replies.every(r=>r.status==='applied');
    results.push({utterance,ok,planningWallMs:plan[i].wallMs??null,compileMs,submittedMs,nextPaintOpportunityMs,engineMs:replies.reduce((sum,r)=>sum+(r.elapsedMs??0),0),
      replies,state:{step:s.step,chapter:s.chapter,values:v,branch:s.branch,profit:s.totals.profit,delta:s.totals.delta}});
    if(images)await page.shot(resolve(images,'A'+(i+1)+'.png'));
    if(pause>0)await new Promise(r=>setTimeout(r,pause));
  }
  return {passed:results.filter(x=>x.ok).length,results,links,errors:page.errors()};
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
 const [html,where,planFile]=process.argv.slice(2);
 const plan=JSON.parse(readFileSync(planFile??new URL('intent-plan.json',import.meta.url)));
 const browser=await launch({developer:false});
 try{
   const page=await browser.page(pathToFileURL(resolve(html)).href);await page.ready();
   const result=await play(page,plan,{images:where});
   console.log(result.passed,'/',plan.length,result.errors);
   if(where)writeFileSync(resolve(where,'result.json'),JSON.stringify(result,null,2));
   if(result.passed!==plan.length||result.errors.length)process.exitCode=1;
 }finally{await browser.close();}
}
