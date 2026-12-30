import {fontMap} from './font-map.mjs';

const inspected=new WeakMap();
// Nominal character coverage of authored text, including selectable labels.
// This is intentionally independent of font shaping and browser fallback.
export function vectorCoverage(prog,font){
  if(!inspected.has(font.bytes))inspected.set(font.bytes,fontMap(font.bytes));
  const map=inspected.get(font.bytes),seen=new Set(),rows=new Map();
  let formatted=false;
  const add=text=>{for(const c of text)if(!/[\r\n\t]/.test(c))seen.add(c);};
  function visit(x){
    if(x.k==='ifx'){visit(x.a);visit(x.b);return;}
    for(const p of x.parts){
      if(p.row){
        // A shorter row can share the start of another's interned labels.
        const {base,n}=p.row,covered=rows.get(base)??0;
        for(let i=covered;i<n;i++)add(prog.strings[base+i]);
        if(n>covered)rows.set(base,n);
      }else if(p.ids){
        for(const id of p.ids)add(prog.strings[id]);
        if(p.fallback!==undefined)add(prog.strings[p.fallback]);
      }else if(p.e)formatted=true;
      else add(p.lit);
    }
  }
  for(const x of prog.vectorLabels??[])visit(x);
  const details={format:font.format,bytes:font.bytes.length,status:map.status,
    literalCharacters:seen.size,formatted};
  if(map.status!=='known')return {...details,reason:map.reason};
  const missing=[],uncertain=[];
  for(const c of seen){
    const has=map.has(c.codePointAt(0));
    if(has===false)missing.push(c);
    else if(has===undefined)uncertain.push(c);
  }
  return {...details,missing,uncertain};
}
