// Static, local views of checked networks. Never turn a subset of displayed
// equations into a solve plan: even a single probe can need all unknowns.
import {networkNotation} from './network.mjs';

function targets(net){
  const entries=new Map();
  const bind=(name,roots=[name])=>entries.set(name,{name,roots});
  for(const r of [...net.fixed,...net.balances])bind(r.node);
  for(const r of net.relations)if(!r.name.startsWith('$'))bind(r.name);
  for(const c of net.spatial?.candidates??[]){
    // A pair selector works even when the author added no probe. Its order
    // never changes the direction of a declared probe.
    bind(c.a+','+c.b,[c.name]);
    bind(c.b+','+c.a,[c.name]);
    if(c.probe)bind(c.probe+'_info',[c.name]);
  }
  for(const b of net.balances)if(b.storage&&net.queries.includes(b.node))
    bind(b.node+'_carry',[b.node]);

  // network-retain records checked projections in a canonical form:
  // a result path, or vecN(path, ...). Resolve only against actual result
  // fields, never by guessing dependencies from names or printed equations.
  const publishes=[];
  for(const [name,label] of Object.entries(net.retained?.publish??{})){
    const pack=/^vec[234]\((.*)\)$/.exec(label);
    const paths=pack?pack[1].split(', '):[label];
    const roots=new Set(),unresolved=[];
    for(const path of paths){
      const field=entries.get(path.split('.')[0]);
      if(field)for(const key of field.roots)roots.add(key);
      else unresolved.push(path);
    }
    publishes.push({name,label,roots:[...roots],unresolved});
  }
  for(const p of publishes){
    const direct=entries.get(p.name);
    if(direct&&p.label!==p.name)entries.set(p.name,{...p,conflict:true});
    else entries.set(p.name,p);
  }
  return entries;
}

export function resolveFocus(networks,selector){
  if(typeof selector!=='string'||!selector.trim())throw Error('Expected a quantity, probe, publication or spatial pair');
  const matches=[],hints=[];
  for(const net of networks){
    const full=net.module+'.'+net.name,entries=targets(net);
    for(const [key,entry] of entries){
      if(selector===key||selector===net.name+'.'+key||selector===full+'.'+key)
        matches.push({net,full,entry});
    }
    if(hints.length<5){
      const keys=[...entries.keys()];
      hints.push(full+' ('+keys.slice(0,8).join(', ')+(keys.length>8?', …':'')+')');
    }
  }
  if(!matches.length)throw Error('Unknown equation target '+selector+'. Available targets include '+hints.join(', '));
  if(matches.length>1)throw Error('Ambiguous equation target '+selector+'. Qualify with '+
    matches.map(({full,entry})=>full+'.'+entry.name).join(' or '));
  const {entry,full}=matches[0];
  if(entry.conflict)throw Error('Ambiguous '+full+'.'+entry.name+' refers to a quantity and a different publication ('+entry.label+')');
  return matches[0];
}

export function explainFocus(networks,selector){
  const {net,full,entry}=resolveFocus(networks,selector);
  const fmt=networkNotation(net),roots=new Set(entry.roots);
  const incident=r=>roots.has(r.from)||roots.has(r.to);
  const relations=net.relations.filter(r=>roots.has(r.name)||incident(r));
  const names=new Set(relations.map(r=>r.name));
  const candidates=(net.spatial?.candidates??[]).filter(c=>names.has(c.name));
  const rows=new Set(roots),ends=new Set(roots);
  for(const r of relations)for(const n of [r.from,r.to]){
    ends.add(n);
    if(roots.has(r.name))rows.add(n);
  }
  const lines=['local '+full+'.'+entry.name];
  if(entry.label)lines.push('publish '+entry.name+' = '+entry.label+' on status == 0');
  if(entry.unresolved?.length)lines.push('local dependencies unavailable for '+entry.unresolved.join(', '));
  if(candidates.length){
    lines.push('candidates via '+net.spatial.module+' (activation at runtime)');
    for(const c of candidates)lines.push(fmt.candidate(c));
    // The exposed area reads *geometric* contacts even when the flow
    // across one of them has been disabled by a user policy.
    for(const c of candidates)if(c.boundary){
      const contacts=net.spatial.candidates.filter(x=>!x.boundary&&(x.a===c.a||x.b===c.a));
      lines.push('covered('+c.a+') from '+(contacts.map(x=>'area('+x.a+', '+x.b+')').join(' + ')||'0')+' before policy');
    }
  }
  for(const r of net.fixed)if(ends.has(r.node))lines.push(r.node+' = '+fmt.term(r.value));
  for(const d of net.derivations??[])if(d.guard&&relations.some(r=>
    (r.law==='response'||r.law==='potential')&&r.value.expression.startsWith(d.law+'(')))
    lines.push(d.law+' requires '+d.guard);
  for(const r of relations)lines.push(fmt.relation(r));
  for(const r of net.balances)if(rows.has(r.node))lines.push(fmt.balance(r));
  // A known boundary can serve independent components. A selected link
  // sees only its own system. Specified flows enter endpoint balances as
  // prescribed sources and do not join those systems either.
  const systems=net.systems.filter(s=>s.nodes.some(n=>roots.has(n))||
    s.unknown.some(n=>rows.has(n))||s.links.some(n=>roots.has(n)));
  for(const s of systems)lines.push('solver context '+s.strategy+' ['+s.unknown.join(', ')+']');
  if(!systems.length&&roots.size)lines.push('no selected system for this target');
  return lines.join('\n  ');
}
