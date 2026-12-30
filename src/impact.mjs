// A static slice of the checked program. Keep symbol identity until printing:
// imports, shadowing and multiple handlers can all reuse a spelling.
const qualified = s => s.mod.name + '.' + s.name;

export function explainImpact(prog, diags, selector) {
  if (typeof selector !== 'string' || !selector.trim()) throw Error('expected a state name or module.name');
  const matches = prog.states.filter(s => !s.rt && (s.name === selector || qualified(s) === selector));
  const row=prog.ports.find(p=>p.index!==undefined&&(p.name===selector||p.state.mod.name+'.'+p.name===selector));
  if(row)matches.push(row.state);
  if (!matches.length) throw Error('unknown state ' + selector);
  if (matches.length > 1) throw Error('ambiguous state ' + selector + ': ' + matches.map(qualified).join(', '));
  const state = matches[0], line = sp => diags.pos(sp).line;
  const keys = new Map([...prog.keys].map(([name, slot]) => [slot, name]));
  const triggers = new Map(prog.handlers.map(h => [h.fn, 'on ' + h.on +
    (h.on === 'key' ? ' ' + keys.get(h.slot) + (h.down ? ' down' : ' up') : '')]));
  for (const ev of prog.events) for (const h of ev.handlers) triggers.set(h.fn, 'on ' + qualified(ev));
  for(const u of prog.viewBindings??[])triggers.set(u.binding,'@view '+u.name);
  const label = f => triggers.has(f) ? f.mod.name + '.' + triggers.get(f) : qualified(f);
  const counts = new Map();
  for (const f of prog.fns) counts.set(label(f), (counts.get(label(f)) ?? 0) + 1);
  const files = new Map();
  function record(s) { files.set(s.mod.name, diags.files[s.sp[0]].path); }
  function name(f) {
    record(f);
    const id = label(f);
    if (counts.get(id) === 1) return id;
    const pos = diags.pos(f.sp);
    return id + '@' + pos.line + ':' + pos.col;
  }
  record(state);
  const restores = [], direct = [], via = [], reached = new Set(), incoming = new Map();
  function edge(from, to, sp, event) {
    if (!incoming.has(to)) incoming.set(to, []);
    incoming.get(to).push({ from, sp, event });
  }
  for (const f of prog.fns) {
    if (f.mod === prog.rt || f.mod === prog.core) continue;
    for (const c of f.calls) if (!c.internal) edge(f, c.fn, c.sp);
    // The checker visits the LHS to type it. Only compound assignments read
    // the old value. Preserve reads inside index expressions and on the RHS.
    const targets = new Set();
    function visit(block) {
      for (const s of block?.body ?? []) {
        if (s.k === 'assign' && s.op === '=') {
          let root = s.target;
          while (root.k === 'index' || (root.k === 'member' && !root.ref)) root = root.a;
          if (root.ref === state) {
            targets.add(root.sp);
            if (s.restore) {
              const {line,col}=diags.pos(root.sp);
              restores.push({fn:name(f),line,col,initial:diags.pos(state.decl.e.sp)});
            }
          }
        } else if (s.k === 'emit') {
          for (const h of s.ev.handlers) edge(f, h.fn, s.sp, qualified(s.ev));
        } else if (s.k === 'if') { visit(s.a); visit(s.b); }
        else if (s.k === 'for' || s.k === 'while') visit(s.body);
      }
    }
    // Only writes need a statement walk. The checker records an emit as
    // a write with no state symbol, and stores its resolved event on the AST.
    if (f.direct.some(e => e.eff === 'state.write' && (!e.state || e.state === state))) visit(f.body);
    const sites = {};
    function add(kind, sp) { (sites[kind] ??= new Set()).add(line(sp)); }
    for (const e of f.direct) if (e.state === state) {
      if (e.eff === 'state.write') add('write', e.sp);
      if (e.eff === 'state.read' && !targets.delete(e.sp)) add('read', e.sp);
    }
    for (const h of f.hints ?? []) if (h.state === state) add(h.field?'domain':'hint', h.sp);
    if (!Object.keys(sites).length) continue;
    for (const kind of Object.keys(sites)) sites[kind] = [...sites[kind]].sort((a, b) => a - b);
    direct.push({ fn: name(f), ...sites });
    reached.add(f);
  }
  // Grow the set while iterating. Emit each edge once even for recursive
  // functions, shared callees and cyclic event delivery.
  for (const to of reached) for (const { from, sp, event } of incoming.get(to) ?? []) {
    via.push({ from: name(from), to: name(to), line: line(sp), ...(event && { event }) });
    reached.add(from);
  }
  const { domain, port } = state.decl;
  const projection=state.decl.domainAttrs?.choices?.args[0],rows=projection?.a?.ref;
  const input=state.decl.control?.projections?.get('choices'),table=input?.ref??input?.a?.ref;
  const choiceSource=table?{
    array:qualified(table),reference:diags.pos(input.sp),definition:diags.pos(table.sp),
    projection:input.ref?'values':'indices',count:table.ty.n
  }:rows?.decl?.rowLabels&&{
    array:qualified(rows),reference:diags.pos(projection.sp),definition:diags.pos(rows.sp),
    labels:rows.decl.rowLabels.map(t=>diags.pos(t.sp))
  };
  return {
    state: qualified(state), type: state.ty.name, line: line(state.sp), files: Object.fromEntries(files),
    ...(row&&{outputRow:{name:row.name,index:row.index,type:row.type,at:diags.pos(row.sp),
      scope:'Reads and writes apply conservatively to the containing array.'}}),
    ...(state.decl.rowKeys&&{rows:{
      keys:state.decl.rowKeys.map(({name,sp},index)=>({name,index,at:diags.pos(sp)})),
      staticUses:(state.decl.rowReferences??[]).map(({sp,...r})=>({...r,at:diags.pos(sp)}))
    }}),
    ...(state.decl.presentationUses&&{presentation:state.decl.presentationUses.map(({id,field,sp})=>({id,field,line:line(sp)}))}),
    ...(state.decl.inputSources&&{sources:Object.fromEntries(Object.entries(state.decl.inputSources).map(([k,refs])=>
      [k,refs.map(({source,sp})=>({source,line:line(sp)}))]))}),
    ...(choiceSource&&{choiceSource}),
    ...(port && { port }), ...(domain && { domain }), ...(restores.length&&{restores}), direct, via,
    scope: 'Static references and possible call/event paths only. Excludes host code, runtime reachability and data flow through other states.'
  };
}
