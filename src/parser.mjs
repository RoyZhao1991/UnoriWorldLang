import { spline } from './spline.mjs';
import { lex } from './lexer.mjs';

export const RESERVED = new Set(['use', 'pub', 'const', 'state', 'uniform', 'struct', 'fn', 'on', 'let', 'var', 'if', 'else', 'while', 'for', 'in', 'return', 'break', 'continue', 'true', 'false', 'draw', 'place', 'emit', 'with']);
const DECLS = new Set(['type','network','imprint','optics','storage','reside','checkpoint','observe','readback','compute','cinema','cloud','universe','texture', 'input', 'output', 'use', 'pub', 'const', 'state', 'uniform', 'struct', 'fn', 'event', 'on', 'mesh', 'patch', 'spline', 'part', 'material', 'sky', 'timeline', 'world', 'program', 'presentation', '@']);
const PREC = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '|': 5, '^': 6, '&': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10 };
const join = (a, b) => [a[0], a[1], b[2]];
class Bail extends Error {}

// Check, bake and final layout have distinct annotated ASTs. Shared tokens
// stay immutable. Interpolation has its own bounds and cursor.
function tokensFor(text, file, diags, streams) {
  if (!streams) return lex(text, file, diags);
  if (typeof streams === 'function') return streams(text, file, diags, lex);
  const prior = streams[file];
  if (prior?.text === text) return prior.tokens;
  const count = diags.list.length;
  const tokens = lex(text, file, diags);
  if (diags.list.length === count) streams[file] = {text, tokens};
  return tokens;
}

// The constructor syntax admits exactly Name{...} and module.Name{...}.
// Keep the qualifier and the written name span through type resolution.
export function recordTypeName(n){
  return n.k==='name'?{k:'tname',name:n.name,sp:n.sp}:
    {k:'tname',mod:n.a.name,name:n.name,sp:n.sp};
}

// Infer only a type fixed by WL syntax, before configured imports can
// replace a constant's value. Keep constructors in the normal checker so
// invalid arguments, visibility, effects and resource limits still apply.
function declaredValueType(e,kind) {
  if(e.k==='struct'&&(kind==='const'||kind==='state'))
    return {...recordTypeName(e.name),inferred:true};
  let name;
  const v = e.k === 'un' && e.op === '-' ? e.a : e;
  if (v.k === 'int') name = 'i32';
  else if (v.k === 'float') name = 'f32';
  else if (e.k === 'bool') name = 'bool';
  else if (e.k === 'color') name = 'vec3';
  else if (e.k === 'call' && e.f.k === 'name' && /^vec[234]$/.test(e.f.name)) name = e.f.name;
  if (name) return { k: 'tname', name, sp: e.sp, inferred: true };
}

export function parse(text, file, diags, streams) {
  let toks = tokensFor(text, file, diags, streams), p = 0, noStruct = false;
  const peek = (o = 0) => toks[Math.min(p + o, toks.length - 1)];
  const next = () => toks[Math.min(p++, toks.length - 1)];
  const show = t => t.k === 'nl' ? 'end of line' : t.k === 'eof' ? 'end of file' : `\`${text.slice(t.sp[1], t.sp[2])}\``;
  const fail = (msg, t = peek(), help) => { diags.error('E0110', t.sp, msg, help); throw new Bail(); };
  const isOp = (v, o = 0) => peek(o).k === 'op' && peek(o).v === v;
  const isId = (v, o = 0) => peek(o).k === 'id' && peek(o).v === v;
  const eatOp = v => isOp(v) && next();
  const eatId = v => isId(v) && next();
  const op = (v, ctx) => eatOp(v) || fail(`expected \`${v}\`${ctx ? ' ' + ctx : ''}, found ${show(peek())}`);
  const kw = (v, ctx) => eatId(v) || fail(`expected \`${v}\`${ctx ? ' ' + ctx : ''}, found ${show(peek())}`);
  const nls = () => { while (peek().k === 'nl' || isOp(';')) p++; };
  const ident = what => {
    const t = peek();
    if (t.k !== 'id') fail(`expected ${what}, found ${show(t)}`);
    if (RESERVED.has(t.v)) fail(`\`${t.v}\` is a keyword and cannot be used as ${what}`);
    return next();
  };
  const endStmt = () => { if (peek().k === 'nl' || isOp(';')) nls(); else if (!isOp('}') && peek().k !== 'eof') fail(`expected end of statement, found ${show(peek())}`, peek(), 'put each statement on its own line'); };
  const str = what => peek().k === 'str' ? next() : fail(`expected ${what} string, found ${show(peek())}`);

  function type(inferLength=false) {
    if (isOp('[')) {
      const s = next().sp, el = type();
      if (inferLength && isOp(']')) return {k:'tarray',el,inferredLength:true,sp:join(s,next().sp)};
      op(';', 'in array type `[T; N]`');
      const n = expr(); return { k: 'tarray', el, n, sp: join(s, op(']').sp) };
    }
    const a = ident('a type');
    if (eatOp('.')) { const b = ident('a type name'); return { k: 'tname', mod: a.v, name: b.v, sp: join(a.sp, b.sp) }; }
    return { k: 'tname', name: a.v, sp: a.sp };
  }
  function params(typed = true, defaults = false) {
    const out = []; op('(');
    while (!isOp(')')) {
      const n = ident('a parameter name');
      if (typed) op(':', 'after parameter name');
      const param = { name: n.v, tyx: typed ? type() : null, sp: n.sp };
      if (defaults && eatOp('=')) param.defaultValue = expr();
      else if (out.at(-1)?.defaultValue) fail('a required parameter cannot follow a default parameter', n);
      out.push(param);
      if (!eatOp(',')) break;
    }
    op(')'); return out;
  }
  function list(close, item, signedRows = false) { // comma or newline separated
    const out = []; nls();
    while (!isOp(close)) { out.push(item()); if (!eatOp(',') && peek().k !== 'nl' && !isOp(close) && !(signedRows && isOp('-') && text.slice(toks[p-1].sp[2],peek().sp[1]).includes('\n'))) fail(`expected \`,\` or \`${close}\`, found ${show(peek())}`); nls(); }
    return [out, next()];
  }
  const fields = (recipe=false) => list('}', () => { const n = recipe && isId('emit') ? next() : ident('a field name'); op(':', `after field \`${n.v}\``); return { name: n.v, sp: n.sp, value: free(expr) }; });
  const free = f => { const o = noStruct; noStruct = false; try { return f(); } finally { noStruct = o; } };
  const header = f => { const o = noStruct; noStruct = true; try { return f(); } finally { noStruct = o; } };

  function expr(min = 1) {
    const first = peek().sp;
    let a = unary();
    for (;;) {
      // Grouping is transparent in the AST. Keep complete operand bounds for
      // source edits, even when only one edge of a product is parenthesized.
      const last = toks[p - 1].sp;
      if (first[1] !== a.sp[1] || last[2] !== a.sp[2]) a.sourceSp = join(first, last);
      const t = peek(), pr = t.k === 'op' ? PREC[t.v] : 0;
      if (!pr || pr < min) return a;
      next();
      const b = expr(pr + 1);
      if ((pr === 3 || pr === 4) && peek().k === 'op' && [3, 4].includes(PREC[peek().v])) fail('comparisons cannot be chained', peek(), 'write `a < b && b < c`');
      a = { k: 'bin', op: t.v, a, b, sp: join(a.sp, b.sp) };
    }
  }
  function unary() {
    const t = peek();
    if (t.k === 'op' && (t.v === '-' || t.v === '!')) { next(); const a = unary(); return { k: 'un', op: t.v, a, sp: join(t.sp, a.sp) }; }
    let e = primary();
    for (;;) {
      if (eatOp('.')) { const n = peek().k === 'id' ? next() : fail(`expected a member name, found ${show(peek())}`); e = { k: 'member', a: e, name: n.v, nsp: n.sp, sp: join(e.sp, n.sp) }; }
      else if (isOp('[')) { next(); const i = free(expr); e = { k: 'index', a: e, i, sp: join(e.sp, op(']').sp) }; }
      else if (isOp('(')) {
        next(); const args = [];
        while (!isOp(')')) { args.push(free(expr)); if (!eatOp(',')) break; }
        e = { k: 'call', f: e, args, sp: join(e.sp, op(')', 'to close the argument list').sp) };
      } else if (isOp('{') && !noStruct && (e.k === 'name' && /^[A-Z]/.test(e.name) || e.k === 'member' && e.a.k === 'name' && /^[A-Z]/.test(e.name))) {
        next(); const [fs, end] = fields(); e = { k: 'struct', name: e, fields: fs, sp: join(e.sp, end.sp) };
      } else return e;
    }
  }
  // Only a top-level data row may contain positional record fields.
  // A comma group elsewhere needs an expected vector type from the checker.
  let rowStart;
  const rowLabelAt=i=>peek(i).k==='str'&&isOp(':',i+1);
  const namedRow=(i=0)=>peek(i).k==='id'&&(isOp(':',i+1)||rowLabelAt(i+1));
  function dataRows(tyx) {
    const start=op('[','before array rows').sp;
    if (isOp(']')) fail('array literals cannot be empty');
    const items=[],labels=[],seen=new Map();
    const keys=[],names=new Map(),named=namedRow(),labelled=rowLabelAt(named?1:0);
    do {
      if(named!==namedRow())fail('give every row a name or none');
      if(named){
        const key=ident('a row name');
        if(names.has(key.v))diags.error('E0487',key.sp,'duplicate row name '+key.v,
          'use distinct names within this array',[{msg:'first name',sp:names.get(key.v)}]);
        else names.set(key.v,key.sp);
        keys.push({name:key.v,sp:key.sp});
        if(!labelled)op(':','after the row name');
      }
      if (labelled) {
        const key=str('a literal label for every row'),parts=interpolate(key);
        op(':','after row label');
        if (parts.some(p=>p.lit===undefined)) fail('row labels must be literal text',key);
        const label=parts.map(p=>p.lit).join('');
        if (!label.trim()) fail('row labels must be nonempty',key);
        if (seen.has(label)) diags.error('E0485',key.sp,'duplicate row label '+label,
          'use distinct labels',[{msg:'first label',sp:seen.get(label)}]);
        else seen.set(label,key.sp);
        labels.push({k:'str',v:key.v,parts,sp:key.sp});
      } else if (rowLabelAt(0)) fail('label every row or none',peek());
      rowStart=peek();
      try { items.push(free(expr)); } finally { rowStart=undefined; }
    } while (eatOp(',')&&!isOp(']'));
    const sp=join(start,op(']','after array rows').sp);
    if (tyx.inferredLength) tyx.n={k:'int',v:items.length,sp:tyx.sp};
    return {e:{k:'array',items,sp},...(named?{rowKeys:keys}:{}),...(labelled?{rowLabels:labels}:{})};
  }
  function primary() {
    const t = peek();
    if (t.k === 'int' || t.k === 'float' || t.k === 'color') { next(); return { k: t.k, v: t.v, sp: t.sp }; }
    if (t.k === 'str') { next(); return { k: 'str', v: t.v, parts: interpolate(t), sp: t.sp }; }
    if (isId('true') || isId('false')) { next(); return { k: 'bool', v: t.v === 'true', sp: t.sp }; }
    if (eatOp('(')) {
      const e=free(expr);
      if (eatOp(',')) {
        const values=[e];
        while (!isOp(')')) { values.push(free(expr)); if (!eatOp(',')) break; }
        return {k:t===rowStart?'recordRow':'vectorLiteral',values,sp:join(t.sp,op(')','after components').sp)};
      }
      op(')', 'to close the parenthesis'); return e;
    }
    if (isId('if')) {
      next(); const c = header(expr); op('{'); nls(); const a = free(expr); nls(); op('}'); kw('else', 'because an `if` expression needs both values');
      if (isId('if')) { const b = primary(); return { k: 'ifx', c, a, b, sp: join(t.sp, b.sp) }; }
      op('{'); nls(); const b = free(expr); nls(); return { k: 'ifx', c, a, b, sp: join(t.sp, op('}').sp) };
    }
    if (eatOp('[')) {
      if (isOp(']')) fail('array literals cannot be empty');
      const first = free(expr);
      if (eatOp(';')) { const n = free(expr); return { k: 'repeat', a: first, n, sp: join(t.sp, op(']').sp) }; }
      const items = [first];
      while (eatOp(',') && !isOp(']')) items.push(free(expr));
      return { k: 'array', items, sp: join(t.sp, op(']').sp) };
    }
    if (t.k === 'id' && !RESERVED.has(t.v)) { next(); return { k: 'name', name: t.v, sp: t.sp }; }
    return fail(`expected an expression, found ${show(t)}`);
  }
  // "Score {score} time {t:.1}" -> literal and expression parts; expressions keep real source spans
  function interpolate(t) {
    const parts = [], b = t.sp[1] + 1, s = t.v; let lit = '';
    // In {condition?yes:no} only the condition is WL code. The two
    // labels are literal data. Keep quotes and braces in other kinds of
    // strings (e.g. presentation JSON) entirely outside this grammar.
    function labels(start) {
      const text = ['', ''];
      let side = 0;
      const invalid = (i, msg) => fail(msg, {sp:[file,b+i,b+i+1]},
        'write {condition?yes:no} and escape literal ? : { } or backslash with a backslash');
      for (let i = start; i < s.length; i++) {
        const ch = s[i];
        if (ch === '}') {
          if (!side) invalid(i, 'a conditional label needs a colon between its two alternatives');
          return {text,end:i};
        }
        if (ch === ':' && !side) { side = 1; continue; }
        if (ch === ':' || ch === '?' || ch === '{') invalid(i, 'unexpected separator or opening brace in conditional label');
        if (ch === '\\') {
          const esc = s[++i];
          if (!esc || !'?:{}"\\n'.includes(esc)) invalid(i-1, 'invalid escape in conditional label');
          text[side] += esc === 'n' ? '\n' : esc;
        } else text[side] += ch;
      }
      invalid(start-1, 'unclosed conditional label');
    }
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\') { const c = s[++i]; lit += c === 'n' ? '\n' : c; continue; }
      if ((s[i] === '{' || s[i] === '}') && s[i + 1] === s[i]) { lit += s[i++]; continue; }
      if (s[i] !== '{') { lit += s[i]; continue; }
      const j = s.indexOf('}', i);
      if (j < 0) { diags.error('E0105', [file, b + i, b + i + 1], 'unclosed `{` in string', 'write `{{` for a literal brace'); break; }
      const field = s.slice(i + 1, j), split = field.indexOf('?');
      const m = split < 0 && /:\.(\d)$/.exec(field);
      const end = split < 0 ? j - (m ? m[0].length : 0) : i + 1 + split;
      const choice = split < 0 ? null : labels(end + 1);
      if (lit) { parts.push({ lit }); lit = ''; }
      const save = [toks, p]; toks = lex(text, file, diags, b + i + 1, b + end); p = 0;
      try {
        const e = expr(); if (peek().k !== 'nl') fail(`unexpected ${show(peek())} in string interpolation`);
        parts.push(choice ? {e,labels:choice.text} : {e,digits:m ? +m[1] : 2,...(m&&{precision:true})});
      } finally { [toks, p] = save; }
      i = choice ? choice.end : j;
    }
    if (lit) parts.push({ lit });
    return parts;
  }

  function block() {
    const s = op('{').sp, body = []; nls();
    while (!isOp('}')) {
      const t=peek();
      if (t.k === 'eof') fail('unclosed block', { sp: s });
      // A contextual statement. restore(...), restore.x and restore = ...
      // retain their usual meaning. Keep the span of every written name.
      if (t.k==='id' && t.v==='restore' && peek(1).k==='id') {
        const keyword=next(),seen=new Map();
        do {
          const {v:name,sp}=ident('a state or output name after restore');
          if (isOp('.') || isOp('[')) fail('restore needs a whole state or output in this module',peek());
          if (seen.has(name)) diags.error('E0484',sp,'duplicate restore target '+name,
            'list each target once',[{msg:'first target',sp:seen.get(name)}]);
          else seen.set(name,sp);
          body.push({k:'assign',op:'=',target:{k:'name',name,sp},e:{k:'initial',sp},restore:keyword.sp,sp});
        } while (eatOp(','));
      } else body.push(free(stmt));
      endStmt();
    }
    return { k: 'block', body, sp: join(s, next().sp) };
  }
  // Re-enter the ordinary parser when a provisional semantic hit fails
  // binding checks. Never keep a cursor or parser closure between checks.
  const readFunction=streams?.functions?.reader(diags,file,toks,start=>{
    p=start;
    return {block:block(),end:p};
  });
  // Use an unspellable binding for the parent frame. Assembly placement
  // then uses the same typed Transform product as any ordinary expression.
  let inPart=false;
  function placement(sp) {
    const local=eatId('at') ? expr() : null;
    if (inPart) {
      const parent={k:'name',name:'$parent',sp};
      return local ? {k:'bin',op:'*',a:parent,b:local,sp:local.sp} : parent;
    }
    return local ?? {k:'struct',name:{k:'name',name:'Transform',sp},fields:[],sp};
  }
  function stmt() {
    const t = peek();
    if (t.k === 'id') switch (t.v) {
      case 'let': case 'var': { next(); const n = ident('a variable name'); const tyx = eatOp(':') ? type() : null; op('=', `(\`${n.v}\` needs an initial value)`); const e = expr(); return { k: 'let', mut: t.v === 'var', name: n.v, nsp: n.sp, tyx, e, sp: join(t.sp, e.sp) }; }
      case 'if': return ifStmt();
      case 'while': { next(); const c = header(expr); const body = block(); return { k: 'while', c, body, sp: join(t.sp, c.sp) }; }
      case 'for': { next(); const n = ident('a loop variable'); kw('in'); const lo = header(expr); op('..', 'in `for i in lo..hi`'); const hi = header(expr); const body = block(); return { k: 'for', name: n.v, nsp: n.sp, lo, hi, body, sp: join(t.sp, hi.sp) }; }
      case 'return': { next(); const e = peek().k === 'nl' || isOp('}') || isOp(';') ? null : expr(); return { k: 'return', e, sp: e ? join(t.sp, e.sp) : t.sp }; }
      case 'break': case 'continue': next(); return { k: t.v, sp: t.sp };
      case 'emit': { next(); const e = expr(); if (e.k !== 'call') fail('`emit` needs an event call such as `emit Scored(10)`', t); return { k: 'emit', f: e.f, args: e.args, sp: join(t.sp, e.sp) }; }
      case 'mount': {
        if (peek(1).k !== 'id') break; // keep mount(...) as a normal function call
        next();
        const e=header(expr);
        if (e.k!=='call') fail('expected a part instance, e.g. mount Wheel() at axle',t);
        e.mount=true;
        const at=placement(t.sp);
        e.args.push(at);
        return {k:'expr',e,sp:join(t.sp,at.sp===t.sp?t.sp:at.sp)};
      }
      case 'draw': case 'place': {
        next(); const mesh = header(expr); kw('with', 'and a material'); const mat = header(expr);
        if (!inPart && !isId('at')) fail('expected `at` and a transform');
        const at = placement(t.sp); const tint = eatId('tint') ? expr() : null;
        const radiance=eatId('radiance')?expr():null;
        return { k: 'draw', bake: t.v === 'place', mesh, mat, at, tint, radiance, sp: join(t.sp, (radiance ?? tint ?? at).sp) };
      }
      default: if (peek(1).k === 'op' && peek(1).v === '{' && !RESERVED.has(t.v)) { next(); next(); const [fs, end] = fields(); return { k: 'scene', name: t.v, nsp: t.sp, fields: fs, sp: join(t.sp, end.sp) }; }
    }
    const e = expr(), o = peek();
    if (o.k === 'op' && ['=', '+=', '-=', '*=', '/='].includes(o.v)) { next(); const v = expr(); return { k: 'assign', op: o.v, target: e, e: v, sp: join(e.sp, v.sp) }; }
    if (e.k !== 'call') fail('this expression has no effect', { sp: e.sp }, 'only calls can stand alone as statements');
    return { k: 'expr', e, sp: e.sp };
  }
  function ifStmt() {
    const t = next(), c = header(expr), a = block(); let b = null;
    if (peek().k === 'nl' && isId('else', 1)) next();
    if (eatId('else')) b = isId('if') ? { k: 'block', body: [ifStmt()], sp: peek().sp } : block();
    return { k: 'if', c, a, b, sp: join(t.sp, c.sp) };
  }

  function literalData(file=null,input=false,allowLists=false){
    // Data remains literal. Input declarations can additionally project a
    // typed constant array. Keep the binding out of the serialized record.
    const spans=new Map(),units=new Map(),intFields=new Set();
    let projections,iterations,current,fields;
    function item(path){
      if(!allowLists||!isId('for'))return literal(path);
      if(current)fail('nested static loops are not supported');
      const start=next(),name=ident('a loop variable');
      kw('in');
      const lo=header(expr);
      op('..','in a static list range');
      const hi=header(expr);
      if(!isOp('{'))fail('expected a record after the static range');
      current={name:name.v,nsp:name.sp,lo,hi,fields:new Map()};
      const body=literal(path);
      current.sp=join(start.sp,spans.get(path));
      (iterations??=new Map()).set(body,current);
      current=null;
      return body;
    }
    function literal(path){
      const start=peek();
      function read(){
        if(eatOp('{')){
          const out={};
          list('}',()=>{
            const k=next();
            if(k.k!=='id'&&k.k!=='str')fail('expected a presentation field',k);
            if(k.v in Object.prototype||Object.hasOwn(out,k.v))fail('unsafe or duplicate field '+k.v,k);
            op(':');out[k.v]=literal(path?path+'.'+k.v:k.v);
          });
          return out;
        }
        if(eatOp('[')){let i=0;return list(']',()=>item(path+'.'+i++))[0];}
        if(eatId('true'))return true;
        if(eatId('false'))return false;
        if(eatId('null'))return null;
        if(input&&path==='choices'&&start.k==='id'){
          projections=new Map([[path,expr()]]);
          return null;
        }
        if(allowLists&&!current&&(isId('format')||isId('binding'))&&isOp('(',1)){
          const slot={};
          (fields??=new Map()).set(slot,expr());
          return slot;
        }
        if(current&&(start.k==='id'||isOp('(')||isOp('-')&&peek(1).k==='id'||
            (start.k==='int'||start.k==='float')&&peek(1).k==='op'&&PREC[peek(1).v])){
          // Only these identities denote expressions. User data can freely
          // use the same field names as compiler nodes.
          const slot={};
          current.fields.set(slot,expr());
          return slot;
        }
        const sign=eatOp('-')?-1:1,a=next();
        if(a.k==='int'||a.k==='float'){
          if(!Number.isFinite(a.v))fail('expected a finite number',a);
          // Option counts can require an integer literal even when a
          // float or unit conversion yields the same numeric value.
          if(a.k==='int'&&!path.includes('.'))intFields.add(path);
          if(a.unit)units.set(path,a.unit);
          return sign*a.v;
        }
        if(sign===1&&a.k==='color')return text.slice(a.sp[1],a.sp[2]);
        if(sign===1&&a.k==='str'){
          try{return JSON.parse('"'+a.v+'"');}catch{fail('invalid escape in presentation text',a);}
        }
        fail('expected a literal for '+path,a,'use a quoted string or a number, record, array or boolean');
      }
      const v=read();spans.set(path,join(start.sp,toks[p-1].sp));return v;
    }
    const value=file?null:literal('');
    return {value,spans,units,intFields,...(projections&&{projections}),
      ...((iterations||fields)&&{iterations:iterations??new Map(),staticFields:fields})};
  }

  function decl() {
    const attrs = {}; const s = peek().sp;
    let domainAttrs;
    while (eatOp('@')) {
      const n = ident('an attribute');
      if(['range','choices','keys','reset'].includes(n.v)){
        domainAttrs??={};
        if(domainAttrs[n.v])fail('duplicate @'+n.v,n);
        op('(');
        const [args,end]=list(')',()=>free(expr));
        domainAttrs[n.v]={args,sp:join(n.sp,end.sp)};
      }else if(n.v==='view'){
        if(Object.hasOwn(attrs,n.v))fail('duplicate @view',n);
        if(eatOp('(')){
          const param=ident('the view interpolation parameter');
          op(')');
          attrs.view={name:param.v,sp:param.sp};
        }else attrs.view=true;
      }else if(n.v==='factor_reuse'){
        if(Object.hasOwn(attrs,n.v))fail('duplicate @'+n.v,n);
        op('(');attrs[n.v]=ident('a factor reuse policy').v;op(')');
      }else attrs[n.v]=eatOp('(')?[next().v,op(')')][0]:true;
      nls();
    }
    const pub = !!eatId('pub'), t = peek(), D = o => ({ pub, attrs, ...(domainAttrs?{domainAttrs}:{}), sp: join(s, toks[p - 1].sp), ...o });
    if(Object.hasOwn(attrs,'factor_reuse')&&t.v!=='network')fail('@factor_reuse requires a network declaration',t);
    if(attrs.view&&t.v!=='uniform')fail('@view requires a uniform declaration',t);
    if(domainAttrs&&t.v!=='state'&&t.v!=='output')fail('state domain attributes require a state or output declaration',t);
    if (t.k !== 'id' || !DECLS.has(t.v)) fail(`expected a declaration, found ${show(t)}`, t, 'top level allows use, const, state, uniform, struct, fn, event, on, mesh, patch, spline, part, material, optics, sky, timeline, world, program and presentation');
    next();
    switch (t.v) {
      case 'type': {
        const n=ident('a type alias');
        op('=');
        return D({k:'type',name:n.v,nsp:n.sp,tyx:type()});
      }
      case 'use': {
        const n = ident('a module alias'); kw('from'); const f = str('a module path');
        let options;
        if (eatId('with')) { op('{'); [options] = fields(); }
        return D({ k: 'use', name: n.v, path: f.v, nsp: n.sp, psp: f.sp, options });
      }
      case 'network': {
        const n=ident('a network name'),args=params(),rows=[];
        const valueType=eatOp('->')?type():null;
        op('{');nls();
        while(!isOp('}')){
          const k=ident('a network statement');
          if(['probe','override','rule'].includes(k.v)){
            const n=k.v==='probe'?ident('a probe name'):k;
            op('(');const a=ident('the first endpoint');op(',');const b=ident('the second endpoint');op(')');
            const row={kind:k.v,name:n.v,sp:n.sp,a:a.v,asp:a.sp,b:b.v,bsp:b.sp};
            if(k.v!=='probe'){op('=');row.value=expr();}
            rows.push(row);endStmt();continue;
          }
          if(!['node','fixed','inject','link','resistance','response','potential','flow','solve','body','environment','advance','retain','publish'].includes(k.v))
            fail('expected a quantity, body, environment, advance, retain, publish, physical relation, rule, override, probe or solve',k);
          do{
            const id=ident('a network quantity');
            const row={kind:k.v,name:id.v,sp:id.sp};
            if(k.v==='link'||k.v==='resistance'||k.v==='response'||k.v==='potential'||k.v==='flow'){
              op('(');const a=ident('the first endpoint');op(',');const b=ident('the second endpoint');op(')');
              Object.assign(row,{a:a.v,asp:a.sp,b:b.v,bsp:b.sp});
            }
            if(!['node','body','environment','advance','solve'].includes(k.v)){op('=');row.value=expr();}
            if((k.v==='link'||k.v==='resistance'||k.v==='response'||k.v==='potential')&&eatId('offset'))row.offset=expr();
            rows.push(row);
          }while(['node','body','solve','retain','publish'].includes(k.v)&&eatOp(','));
          endStmt();
        }
        op('}');
        return D({k:'network',name:n.v,nsp:n.sp,params:args,rows,valueType});
      }
      case 'imprint': {
        const n=ident('an imprint name');
        op('[');const count=expr();op(']');kw('from');
        const source=str('a text run'),destination=eatId('to')?str('a chart row'):null;
        const fit=!!eatId('fit'),morph=eatId('morph')?next():null;
        if(morph&&(!['s','ms'].includes(morph.unit)||!Number.isFinite(morph.v)||morph.v<=0))
          fail('imprint morph needs a positive duration such as 300ms',morph);
        return D({k:'imprint',name:n.v,nsp:n.sp,count,source,destination,fit,morph:morph?.v,
          ...(eatId('profile')?{profile:true}:{}),...(eatId('field')?{field:expr()}:{})});
      }
      case 'optics': {
        const n=ident('a model name'),kind=ident('an optical model');
        op('{');const [parameters]=fields();
        return D({k:'optics',name:n.v,nsp:n.sp,model:kind.v,msp:kind.sp,parameters});
      }
      case 'texture': {
        const n=ident('a texture name'), d=D({k:'texture', name:n.v,nsp:n.sp});
        if(eatId('from')) {
          d.file=str('a PNG file').v;
          if(peek().k==='id' && ['normal_gl','normal_dx'].includes(peek().v)){
            d.convention=next().v;
            d.normal=str('a tangent-space normal PNG').v;
            kw('orm');d.orm=str('an occlusion / roughness / metallic PNG').v;
          }
        }
        else { op('['); d.width=expr(); op(','); d.height=expr(); op(']'); }
        const options={linear:'space',srgb:'space',nearest:'filter',smooth:'filter',mipmap:'filter',repeat:'address',clamp:'address'};
        while(peek().k==='id' && Object.hasOwn(options,peek().v)) {
          const arg=next(), key=options[arg.v];
          if(d[key])fail('duplicate texture option '+key,arg);
          d[key]=arg.v;
        }
        if(isOp('{')) {
          if(d.file!==undefined)fail('a texture takes either a file or a paint block');
          d.body=block();
        }
        return d;
      }
      case 'input': case 'output':
      case 'const': case 'state': case 'uniform': {
        const port = ['input','output'].includes(t.v) ? t.v : null;
        const kind=port?'state':t.v,canInferRows=kind==='const'||kind==='state'&&port!=='input';
        const n = ident(`a ${t.v} name`), explicit = eatOp(':') ? type(canInferRows) : null;
        op('=', `(every ${t.v} needs an explicit initial value)`);
        if (canInferRows && explicit?.k==='tarray' && (explicit.inferredLength ||
            isOp('[')&&(rowLabelAt(1)||namedRow(1)))) {
          return D({k:kind,port,name:n.v,nsp:n.sp,tyx:explicit,...dataRows(explicit)});
        }
        const e = expr(), tyx = explicit ?? declaredValueType(e,t.v);
        if (!tyx) fail(`cannot infer the type of \`${n.v}\` from this initializer`, e,
          `write \`${n.v}: Type = ...\` or use a literal or vector constructor`+
          (t.v==='const'||t.v==='state'?' or a named struct initializer':''));
        let control;
        if(port==='input'&&eatId('with')){
          if(!isOp('{'))fail('expected a record of input properties after with');
          control=literalData(null,true);
        }
        return D({ k:kind, port, name: n.v, nsp: n.sp, tyx, e, ...(control?{control}:{}) });
      }
      case 'struct': { const n = ident('a struct name'); if (!/^[A-Z]/.test(n.v)) diags.error('E0111', n.sp, 'struct names start with a capital letter'); op('{');
        const [fs] = list('}', () => { const f = ident('a field name'); op(':'); const tyx = type(); return { name: f.v, sp: f.sp, tyx, def: eatOp('=') ? expr() : null }; });
        return D({ k: 'struct', name: n.v, nsp: n.sp, fields: fs }); }
      case 'spline': {
        const n = ident('a profile name'); op('{');
        const number = () => {
          const sign = eatOp('-') ? -1 : 1, t = peek();
          if (t.k !== 'int' && t.k !== 'float') fail('expected a numeric knot or ordinate');
          const v = Math.fround(sign * next().v);
          if (!Number.isFinite(v)) fail('spline values must fit in f32', t);
          return v;
        };
        const [rows] = list('}', () => {
          const sp = peek().sp, x = number(); op(':');
          const y = eatOp('[') ? list(']', number)[0] : [number()];
          return {x,y,sp};
        }, true);
        if (rows.length < 2 || rows.length > 128) fail('a spline needs 2 to 128 knots', n);
        for (const [i,r] of rows.entries()) {
          if (i && r.x <= rows[i-1].x) fail('spline knots must increase strictly in f32', r);
          if (!r.y.length || r.y.length > 4 || r.y.length !== rows[0].y.length) fail('expected the same 1 to 4 values at every knot', r);
        }
        return D(spline(n,rows,fail));
      }
      case 'part': {
        const n=ident('a part name'), ps=params();
        ps.push({name:'$parent',sp:n.sp,tyx:{k:'tname',name:'Transform',sp:n.sp}});
        inPart=true;
        try { return D({k:'fn',part:true,name:n.v,nsp:n.sp,params:ps,retx:null,body:block()}); }
        finally { inPart=false; }
      }
      case 'fn': {
        const n = ident('a function name'), ps = params(true, true), ret = eatOp('->') ? type() : null;
        const d = D({ k:'fn', name:n.v, nsp:n.sp, params:ps, retx:ret });
        if(readFunction)p=readFunction(d,p);
        else d.body=block();
        return d;
      }
      case 'event': { const n = ident('an event name'); return D({ k: 'event', name: n.v, nsp: n.sp, params: params() }); }
      case 'on': {
        let name, arg = null, sub = null; const n = next();
        if (n.k !== 'id') fail(`expected an event after \`on\`, found ${show(n)}`, n);
        name = n.v;
        if (name === 'key') { arg = str('a key code').v; sub = isId('down') || isId('up') ? next().v : fail('expected `down` or `up` after the key code'); }
        if (name === 'pointer') sub = next().v;
        // A lone touch or touch.name is still a user event or module.
        if (name === 'touch' && peek().k === 'id') {
          const phase = next();
          if (!['down','move','up','cancel'].includes(phase.v)) fail('expected `down`, `move`, `up` or `cancel` after `touch`',phase);
          sub = phase.v;
        }
        let mod = null; if (eatOp('.')) { mod = name; name = ident('an event name').v; }
        const ps = isOp('(') ? params(false) : []; const d = D({ k: 'on', name, mod, arg, sub, params: ps, nsp: n.sp }); d.body = block(); return d;
      }
      case 'patch': {
        const n = ident('a parametric surface name');
        let count = null;
        if (eatOp('[')) { count = expr(); op(']'); }
        const d = D({ k:'mesh', patch:true, name:n.v, nsp:n.sp, count, params:params(false) });
        if (eatId('spans')) { op('('); const u=expr(); op(','); d.spans=[u,expr()]; op(')'); }
        d.body = block(); return d;
      }
      case 'mesh': {
        const n = ident('a mesh name'); if (eatId('from')) { const f = str('an .obj or .wlrig path');
          const pose=eatId('pose')?ident('a rotation-vector state').v:null;
          const morph=eatId('morph')?ident('a shape-weight state').v:null;
          return D({ k: 'mesh', name: n.v, nsp: n.sp, file: f.v, pose, morph, psp: f.sp, params: [] }); }
        let count = null, ps = []; if (eatOp('[')) { count = expr(); op(']'); ps = params(false); }
        const d = D({ k: 'mesh', name: n.v, nsp: n.sp, count, params: ps }); d.body = block(); return d;
      }
      case 'material': {
        const n = ident('a material name');
        if (eatId('from')) {
          const f=str('a material intent');
          let options=[];
          if (eatId('with')) {op('{');[options]=fields(true)}
          return D({k:'recipe',name:n.v,nsp:n.sp,intent:f.v,psp:f.sp,options});
        }
        const medium=!!eatId('medium'), deep=medium&&!!eatId('deep');
        let layer=0;
        if(medium && eatId('layer')){
          if(deep || peek().k!=='int' || peek().v<0 || !Number.isSafeInteger(peek().v))
            fail('expected a nonnegative layer number on a finite medium',peek(),'use medium layer 0 for the back surface, then 1 for the next');
          layer=next().v;
        }
        const display=!medium&&!!eatId('display'), blend=!medium&&!!eatId('blend'), twoSided=!!eatId('two_sided');
        if(medium && (isId('display')||isId('blend')))fail('medium resolves its own transmission',peek(),'remove display or blend and return Medium{normal:f.normal}');
        op('{'); nls(); const d = D({ k: 'material', medium, deep, layer, display, blend, twoSided, name: n.v, nsp: n.sp, stages: {} });
        while (!isOp('}')) { const st = ident('`surface` or `displace`'); if (!['surface','displace','varying'].includes(st.v)) fail(`unknown material stage \`${st.v}\``, st, 'stages are `surface(in)`, `varying(v)` and `displace(v)`'); if(d.stages[st.v])fail('duplicate stage '+st.v,st); const ps = params(false); d.stages[st.v] = { params: ps, sp: st.sp, body: block() }; nls(); }
        next(); if (!d.stages.surface) fail(`material \`${n.v}\` needs a \`surface(in)\` stage`, n); return d;
      }
      case 'sky': { const ps = params(false); const d = D({ k: 'sky', params: ps }); d.body = block(); return d; }
      case 'world': { const d = D({ k: 'world', params: [] }); d.body = block(); return d; }

      case 'storage': {
        const n=ident('storage name'); op(':');
        const tyx=type(),source=eatId('from')?ident('CPU state').v:null;
        return D({k:'storage', name:n.v, nsp:n.sp, tyx, source});
      }
      case 'reside': {
        const mesh=ident('a mesh or mesh array');kw('when');const want=ident('a bool request');
        op('->');const status=ident('an i32 residency state');
        return D({k:'reside',mesh,want,status});
      }
      case 'observe': {
        const {v:name,sp}=ident('a frame statistics name');
        return D({k:'state',name,nsp:sp,observe:true,tyx:{k:'tname',name:'FrameStats',sp},
          e:{k:'struct',name:{k:'name',name:'FrameStats',sp},fields:[],sp}});
      }
      case 'checkpoint': {
        kw('when');const save=ident('a bool state');kw('restore');kw('when');
        return D({k:'checkpoint',save,load:ident('a bool state')});
      }
      case 'readback': {
        const rate=ident('start or tick');
        op('->');const target=ident('CPU state');op('=');const source=ident('GPU buffer');
        op('[');const offset=peek().k==='int'?next():ident('index or integer literal');op(']');
        const when=eatId('when')?ident('bool state'):null;
        return D({k:'readback',rate:rate.v,target,source,offset,when});
      }
      case 'compute': {
        const n=ident('kernel name'),args=isOp('(')?params(false):null,rate=ident('start, tick, frame or manual');
        op('->');const dest=ident('output buffer');
        if(!args){
          op('=');
          if(eatId('inverse')){
            op('(');
            const [inverse]=list(')',()=>free(expr));
            return D({k:'compute',name:n.v,nsp:n.sp,rate:rate.v,target:dest.v,inverse});
          }
          kw('argsort');op('(');
          const source=ident('GPU key buffer');
          const field=eatOp('.')?ident('sort component'):null;
          const order=eatOp(',')?ident('ascending or descending'):null;
          op(')');
          return D({k:'compute',name:n.v,nsp:n.sp,rate:rate.v,target:dest.v,rank:{source,field,order}});
        }
        return D({k:'compute',name:n.v,nsp:n.sp,params:args,rate:rate.v,target:dest.v,body:block()});
      }
      case 'cinema': case 'cloud': case 'universe':
      case 'presentation': {
        const file=eatId('from')?str('a local JSON file').v:null;
        return D({k:t.v,file,...literalData(file,false,t.v==='presentation')});
      }
      case 'program': { const n = str('a title'); op('{'); const [fs] = fields(); return D({ k: 'program', title: n.v, fields: fs }); }
      case 'timeline': {
        const n = ident('a timeline name'); op(':', 'and a duration'); const dur = header(expr); op('{'); nls(); const d = D({ k: 'timeline', name: n.v, nsp: n.sp, dur, tracks: [], cues: [] });
        while (!isOp('}')) {
          if (eatId('cue')) { const c = ident('a cue name'); kw('at'); d.cues.push({ name: c.v, sp: c.sp, e: expr() }); nls(); continue; }
          kw('track', 'or `cue`'); const tn = ident('a track name'); op(':'); const tyx = type(); const mode = isOp('{') ? 'linear' : next().v, msp = toks[p - 1].sp; op('{');
          const [keys] = list('}', () => { const k0 = peek().sp, cut = !!eatId('cut'), at = expr(); op('=>', 'between key time and value'); const v = expr(); return { cut, at, v, sp: join(k0, v.sp) }; });
          d.tracks.push({ name: tn.v, sp: tn.sp, tyx, mode, msp, keys }); nls();
        }
        next(); return d;
      }
    }
  }
  const decls = []; nls();
  while (peek().k !== 'eof') {
    const start = p;
    try { decls.push(decl()); endStmt(); } catch (e) {
      if (!(e instanceof Bail)) throw e;
      // resync at the next line that begins with a declaration keyword in column 1
      noStruct = false; if (p === start) p++;
      while (peek().k !== 'eof' && !(DECLS.has(peek().v) && (text[peek().sp[1] - 1] ?? '\n') === '\n')) p++;
    }
  }
  // Context snapshots can serve a later outline without a second parse.
  // Freeze ranges before lowering inserts helpers and consumes attributes.
  const indexes=streams?.contextIndexes;
  if(indexes?.authored&&indexes.authored.at(-1)===file)
    (indexes.declarations??=new Map()).set(file,decls.map(d=>({
      sp:d.sp,block:d.body?.sp,foldable:d.k==='fn'&&!d.part&&!Object.keys(d.attrs??{}).length
    })));
  return decls;
}
