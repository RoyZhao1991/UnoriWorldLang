import {readFileSync as read} from 'node:fs';
import {declarations,source,archive} from './source.mjs';
import assert from 'node:assert/strict';
// Audit only. Reconstruct both variants in memory from the original inventory.
// 'attribute' is a counterfactual token count. It is not accepted WL syntax.
export const files=JSON.parse(read(archive+'/tokens.json')).files.filter(f=>f.kind==='sample');
export function migrate({path,original},mode='with'){
  const text=source(path,original);
  if(!text.includes('presentation'))return;
  const ast=declarations(path,text),p=ast.find(d=>d.k==='presentation'&&d.value);
  if(!p)return;
  const definitions=p.value.controls??{},names=Object.keys(definitions);
  const inputs=ast.filter(d=>d.port==='input'&&names.includes(d.name));
  if(!inputs.length)return;
  const edits=[],insert=(a,b,value)=>edits.push([a,b,value]),stayed=names.filter(k=>!inputs.some(d=>d.name===k));
  let range=0,choice=0,lossy=0,explicitSteps=0,clock=0,bounds=0;
  for(const input of inputs){
    const n=input.name,key='controls.'+n,obj=definitions[n],t=input.tyx.name;
    const token=field=>{const [,i,j]=p.spans.get(field);return text.slice(i,j);};
    let value=token(key);
    if(obj.bind)clock++;
    if('min' in obj&&'max' in obj)bounds++;
    if(mode==='attribute'&&('min' in obj)&&('max' in obj)&&!obj.choices){
      const x=f=>obj[f],s=f=>token(key+'.'+f),num=f=>t==='f32'&&/^[-+]?\d+$/.test(s(f))?s(f)+'.0':s(f);
      if(t==='f32'&&['min','max'].some(f=>Math.fround(x(f))!==x(f)))lossy++;
      const nodes=[];
      const visit=a=>{for(const n of a??[]){if(n.kind==='control'&&n.control===input.name)nodes.push(n);visit(n.nodes);}};
      for(const c of p.value.chapters)visit(c.nodes);
      const steps=new Set(nodes.map(n=>n.step??1));
      if(steps.size>1){insert(input.sp[2],input.sp[2],' with '+value);continue;}
      const step=steps.size?[...steps][0]:1;
      if(nodes.some(n=>n.step!==undefined))explicitSteps++;
      if(step>x('max')-x('min')){insert(input.sp[2],input.sp[2],' with '+value);continue;}
      const stepText=t==='f32'&&Number.isInteger(step)?step+'.0':String(step);
      const prefix='@range('+num('min')+','+num('max')+','+stepText+') ';
      insert(input.sp[1],input.sp[1],prefix);
      const rest=Object.keys(obj).filter(k=>!['min','max'].includes(k)).map(k=>k+':'+s(k));
      value=rest.length?'{'+rest.join(',')+'}':'';
      range++;
    }
    if(mode==='attribute'&&obj.choices)choice++;
    if(value)insert(input.sp[2],input.sp[2],' with '+value);
  }
  const [,i,j]=p.spans.get('controls');
  assert.ok(text.slice(i,j).includes('{')&&!text.slice(i,j).includes('//'));
  const b=text.lastIndexOf('controls',i);
  let start=b,end=j;
  // Preserve ledger and local properties, including their order.
  const are=stayed.map(n=>{const [,i,j]=p.spans.get('controls.'+n);return text.slice(text.lastIndexOf(n,i),j);});
  if(!are.length){
    const bol=text.lastIndexOf('\n',b)+1;
    if(!text.slice(bol,b).trim())start=bol;
    if(text[end]===',')end++;
    if(text[end]==='\n'&&start===bol)end++;
  }
  insert(start,end,are.length?'controls:{'+are.join(',')+'}':'');
  let after=text;
  for(const [start,end,v] of edits.sort((a,b)=>b[0]-a[0]))after=after.slice(0,start)+v+after.slice(end);
  return {path,text,after,inputs:inputs.length,range,choice,lossy,explicitSteps,clock,bounds};
}
