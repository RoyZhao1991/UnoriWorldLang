// Exact data stays outside the f32 render buffers. Only public strings cross
// the host boundary. Internal row values are immutable scaled integers.
export function createLedger(spec) {
  const fail = (code, path, detail) => {
    throw Object.assign(new Error(path + ': ' + detail), {code, path});
  };
  const own = (obj, k) => Object.hasOwn(obj, k);
  const copy = x => structuredClone(x);
  function object(x, path) {
    if (!x || typeof x !== 'object' || Array.isArray(x) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(x)))
      fail('TYPE', path, 'expected a record');
    return x;
  }
  function keys(x, allowed, path) {
    for (const key of Object.keys(object(x, path)))
      if (!allowed.includes(key)) fail('FIELD', path + '.' + key, 'unexpected field');
  }
  function label(s, path) {
    if (typeof s !== 'string' || !s.trim()) fail('TYPE', path, 'expected non-empty text');
    return s;
  }
  function day(s, path) {
    if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s) ||
        !Number.isFinite(Date.parse(s)) || new Date(s).toISOString().slice(0,10) !== s)
      fail('DATE', path, 'expected a calendar date YYYY-MM-DD');
    return s;
  }
  function source(x) {
    keys(x, ['id','version','asOf'], 'source');
    label(x.id, 'source.id');
    if (!Number.isSafeInteger(x.version) || x.version < 0)
      fail('VERSION', 'source.version', 'expected a nonnegative safe integer');
    if (typeof x.asOf !== 'string' || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?Z$/.test(x.asOf))
      fail('DATE', 'source.asOf', 'expected an ISO UTC timestamp');
    day(x.asOf.slice(0,10), 'source.asOf');
    return {...x};
  }

  // Input must be exact at the declared scale. Formulas use rational
  // intermediates and round once, on storage of the named result.
  const numeric = f => ['integer','decimal','percent'].includes(f.type);
  const power = n => 10n ** BigInt(n);
  function bound(f, n, path, checkRange = false) {
    if (n >= f.limit || n <= -f.limit) fail('OVERFLOW', path, 'exceeds ' + f.precision + ' digits');
    if (checkRange && (n < f.min || n > f.max)) fail('RANGE', path, 'outside declared range');
    return n;
  }
  function decimal(f, x, path) {
    if (typeof x === 'number' && Number.isSafeInteger(x)) x = String(x);
    if (typeof x !== 'string' || x.length > 128 || !/^[+-]?\d+(\.\d+)?$/.test(x))
      fail('TYPE', path, 'send an exact decimal string or safe integer');
    const [a,b = ''] = x.split('.');
    if (/[1-9]/.test(b.slice(f.scale))) fail('SCALE', path, 'too many fractional digits');
    return bound(f, BigInt(a + b.slice(0, f.scale).padEnd(f.scale, '0')), path);
  }
  function parse(f, x, path, checkRange = true) {
    if (x && typeof x === 'object') {
      keys(x, ['value','unit','currency','period'], path);
      for (const k of ['unit','currency','period'])
        if (own(x,k) && x[k] !== f[k]) fail(k === 'period' ? 'PERIOD' : 'UNIT', path, k + ' mismatch');
      x = x.value;
    }
    if (x === null || x === '' || x === undefined) {
      if (f.nullable && x !== undefined) return null;
      fail('MISSING', path, 'missing value');
    }
    if (f.type === 'text') return label(x, path);
    if (f.type === 'date') {
      const date = day(x, path), span = periods[f.period];
      if (span && (date < span[0] || date > span[1])) fail('PERIOD', path, 'date outside period');
      return date;
    }
    if (f.type === 'bool') {
      if (typeof x !== 'boolean') fail('TYPE', path, 'expected boolean');
      return x;
    }
    return bound(f, decimal(f, x, path), path, checkRange);
  }
  function show(f, x, fixed = false) {
    if (x == null || !numeric(f)) return x;
    const s = (x < 0n ? -x : x).toString().padStart(f.scale+1, '0');
    const point = s.length - f.scale;
    const frac = fixed ? s.slice(point) : s.slice(point).replace(/0+$/, '');
    return (x < 0n ? '-' : '') + s.slice(0, point) + (frac ? '.' + frac : '');
  }
  function rounded(f, pair, path) {
    if (pair === null) return null;
    let [n,d] = pair;
    n *= f.factor;
    if (d < 0n) { d = -d; n = -n; }
    const q = n / d, twice = 2n * ((n < 0n ? -n : n) % d);
    const up = f.round !== 'toward-zero' &&
      (twice > d || (twice === d && (f.round === 'half-away' || q % 2n !== 0n)));
    return bound(f, up ? q + (n < 0n ? -1n : 1n) : q, path);
  }
  function field(name, desc, path) {
    const f = {...desc, name};
    if (numeric(f)) {
      f.precision ??= 38;
      f.scale ??= f.type === 'integer' ? 0 : 2;
      f.round ??= 'half-even';
      if (!Number.isInteger(f.precision) || f.precision < 1 || f.precision > 38 ||
          !Number.isInteger(f.scale) || f.scale < 0 || f.scale > Math.min(18,f.precision) ||
          (f.type === 'integer' && f.scale !== 0)) fail('SCALE', path, 'invalid precision or scale');
      if (!['half-even','half-away','toward-zero'].includes(f.round)) fail('ROUND', path, 'invalid rounding mode');
      if (f.unit === '%' && f.type !== 'percent') fail('UNIT',path,'use type percent for %');
      if (f.type === 'percent') {
        if (f.currency || (f.unit && f.unit !== '%')) fail('UNIT', path, 'percentages use %');
        f.unit = '%';
      }
      f.factor = power(f.scale);
      f.limit = power(f.precision);
      if (own(f, 'min')) f.min = decimal(f, f.min, path + '.min');
      if (own(f, 'max')) f.max = decimal(f, f.max, path + '.max');
      if (f.min > f.max) fail('RANGE', path, 'minimum exceeds maximum');
    } else {
      if (!['text','date','bool'].includes(f.type)) fail('TYPE', path, 'unknown field type');
      if (['unit','currency','precision','round','scale','min','max'].some(k => own(f,k)))
        fail('TYPE',path,'only numeric columns support units, scale and bounds');
    }
    if (f.period != null && (typeof f.period !== 'string' || !own(periods,f.period)))
      fail('PERIOD', path, 'unknown period');
    if (f.unit != null) label(f.unit, path + '.unit');
    if (f.currency != null && !/^[A-Z]{3}$/.test(f.currency)) fail('UNIT', path, 'expected a currency code');
    if (own(f,'nullable') && typeof f.nullable !== 'boolean') fail('TYPE', path, 'expected nullable boolean');
    return f;
  }

  keys(spec,['name','key','periods','columns','params','formulas','source','rows'],'spec');
  const {rows:raw,...metadata} = spec;
  const {name, key, periods = {}, columns, params = {}, formulas = {}} = copy(metadata);
  const origin = source(spec.source);
  label(name,'name');
  for (const [p,span] of Object.entries(object(periods,'periods'))) {
    label(p,'periods');
    if (!Array.isArray(span) || span.length !== 2 || day(span[0],p) > day(span[1],p))
      fail('PERIOD', 'periods.' + p, 'expected [first day, last day]');
  }
  const fields = new Map(), pending = new Set(), order = [];
  const inputs = Object.keys(object(columns,'columns')), knobs = Object.keys(object(params,'params'));
  const options = ['type','scale','precision','round','unit','currency','period','min','max','nullable','label'];
  const names = new Set();
  for (const [kind,defs] of Object.entries({columns,params,formulas})) {
    for (const [k,d] of Object.entries(object(defs,kind))) {
      const path = kind + '.' + k;
      if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(k) || k in Object.prototype || names.has(k))
        fail('FIELD', path, 'duplicate or invalid field name');
      names.add(k);
      if (kind === 'formulas') {
        keys(d,['expr','scale','precision','round','aggregate','zero','label'],path);
      } else {
        keys(d,kind === 'params' ? [...options,'value'] : options,path);
        fields.set(k,field(k,d,path));
      }
    }
  }
  if (!own(columns,key) || !['text','integer'].includes(fields.get(key)?.type) || columns[key].nullable)
    fail('KEY','key','expected a required text or integer column');
  const hasParam = k => own(params,k);
  const sums = inputs.filter(k => k !== key && numeric(fields.get(k)));

  // Equal numbers of calendar months can span different numbers of days.
  function comparePeriods(op, current, prior, path) {
    const x = periods[current], y = periods[prior];
    if (current == null || prior == null || !x || !y) fail('PERIOD',path,'declare both date ranges');
    const next = d => new Date(Date.parse(d)+86400000).toISOString().slice(0,10);
    const month = d => 12*Number(d.slice(0,4)) + Number(d.slice(5,7));
    const span = a => month(a[1])-month(a[0]);
    const end = d => next(d).endsWith('-01');
    const calendar = a => a[0].endsWith('-01') && end(a[1]);
    if (op === 'yoy') {
      const match = (a,b) => month(a)-month(b)===12 &&
        (a.slice(8)===b.slice(8) || (end(a) && end(b)));
      if (calendar(x)!==calendar(y) || !match(x[0],y[0]) || !match(x[1],y[1]))
        fail('PERIOD',path,'expected the same interval one year earlier');
    } else {
      const days = a => Date.parse(a[1])-Date.parse(a[0]);
      if (next(y[1])!==x[0] || !(days(x)===days(y) || (calendar(x)&&calendar(y)&&span(x)===span(y))))
        fail('PERIOD',path,'expected contiguous equal days or complete calendar periods');
    }
  }

  // Compile the small typed expression tree, never source text from a data feed.
  function formula(k) {
    if (fields.has(k)) return fields.get(k);
    const path = 'formulas.' + k;
    if (!own(formulas,k)) fail('FIELD', path, 'unknown operand');
    if (pending.has(k)) fail('CYCLE', path, [...pending,k].join(' -> '));
    pending.add(k);
    const d = formulas[k], deps = new Set();
    const aggregate = d.aggregate ?? 'sum';
    if (!['sum','formula'].includes(aggregate) || !['error','null'].includes(d.zero ?? 'error'))
      fail('FORMULA',path,'invalid aggregate or zero policy');
    let count = 0;
    function compile(x) {
      if (++count > 256) fail('FORMULA',path,'expression too large');
      if (typeof x === 'boolean') return {type:'bool',get:()=>x};
      if (typeof x === 'number' || (typeof x === 'string' && /^[+-]?\d/.test(x))) {
        const n = decimal({scale:18,precision:56,limit:power(56)}, x, path);
        const constant = [n,power(18)];
        return {type:'decimal',zeroConstant:n === 0n,get:()=>constant};
      }
      if (typeof x === 'string') {
        const f = formula(x), param = hasParam(x);
        deps.add(x);
        if (aggregate === 'formula' && !param && (!numeric(f) || x === key))
          fail('FORMULA',path,'no group value for ' + x);
        return {...f,get(row,p) {
          const v = (param ? p : row)[x];
          return v === null || !numeric(f) ? v : [v,f.factor];
        }};
      }
      if (!Array.isArray(x)) fail('FORMULA',path,'expected an operator array or field');
      const [op,...args] = x;
      if (op === 'text' && args.length === 1 && typeof args[0] === 'string') return {type:'text',get:()=>args[0]};
      if (args.length !== (op === 'if' ? 3 : 2)) fail('FORMULA',path,'wrong arity');
      const cond = op === 'if' ? compile(args.shift()) : null;
      const [a,b] = args.map(compile);
      if (cond && cond.type !== 'bool') fail('TYPE',path,'condition must be boolean');
      const growth = ['growth','yoy','periodGrowth'].includes(op);
      if (growth && op !== 'growth') comparePeriods(op,a.period,b.period,path);
      if (!growth && a.period && b.period && a.period !== b.period) fail('PERIOD',path,'mixed periods');
      const period = a.period || b.period;
      const same = a.unit === b.unit && a.currency === b.currency && numeric(a) === numeric(b) &&
        (numeric(a) || a.type === b.type);
      const scalar = f => numeric(f) && !f.unit && !f.currency;
      const compare = ['==','>','>=','<','<='].includes(op);
      const both = numeric(a) && numeric(b);
      const matches = same || (both && (a.zeroConstant || b.zeroConstant));
      let {unit,currency} = a.zeroConstant ? b : a;
      if (compare) {
        if (!matches) fail('UNIT',path,'incompatible comparison');
      } else if (!both) fail('TYPE',path,'expected numeric operands');
      else if (growth || ['+','-','if','ratio'].includes(op)) {
        if (!matches) fail('UNIT',path,'incompatible units or currencies');
        if (growth || op === 'ratio') { unit = '%'; currency = undefined; }
      } else if (op === '*' && scalar(a)) { unit = b.unit; currency = b.currency; }
      else if ((op === '*' || op === '/') && scalar(b)) { /* preserve numerator units */ }
      else if (op === '/' && same) { unit = currency = undefined; }
      else if (op === 'share' || op === 'adjust') {
        if (b.type !== 'percent') fail('UNIT',path,'expected a percentage');
      } else fail('FORMULA',path,'unknown operator or unsupported unit product ' + op);
      return {type: compare ? 'bool' : unit === '%' ? 'percent' : 'decimal', unit, currency, period,
        get(row,p,at) {
          if (cond) {
            const yes = cond.get(row,p,at);
            return yes === null ? null : (yes ? a : b).get(row,p,at);
          }
          const v = a.get(row,p,at), w = b.get(row,p,at);
          if (v === null || w === null) return null;
          if (compare) {
            const l = both ? v[0]*w[1] : v, r = both ? w[0]*v[1] : w;
            return op === '==' ? l === r : op === '>' ? l > r : op === '>=' ? l >= r : op === '<' ? l < r : l <= r;
          }
          const [m,n] = v, [u,t] = w;
          if (op === '+') return [m*t + u*n,n*t];
          if (op === '-') return [m*t - u*n,n*t];
          if (op === '*') return [m*u,n*t];
          if (op === 'share') return [m*u,n*t*100n];
          if (op === 'adjust') return [m*(t*100n+u),n*t*100n];
          if (u === 0n) {
            if (d.zero === 'null') return null;
            fail('ZERO',at,'division by zero');
          }
          const value = op === '/' ? m*t : 100n * (growth ? m*t-n*u : m*t);
          return u < 0n ? [-value,-n*u] : [value,n*u];
        }};
    }
    const expr = compile(d.expr);
    if (!numeric(expr)) fail('TYPE',path,'formula result must be numeric');
    const f = field(k,{...d,type:expr.type === 'percent' ? 'percent' : 'decimal',
      unit:expr.unit,currency:expr.currency,period:expr.period},path);
    f.deps = [...deps];
    f.calc = (r,p,at) => rounded(f, expr.get(r,p,at), at);
    f.aggregate = aggregate;
    fields.set(k,f);
    pending.delete(k);
    order.push(f);
    if (aggregate === 'sum') sums.push(k);
    return f;
  }
  for (const k of Object.keys(formulas)) formula(k);
  const measures = [...sums, ...order.filter(f => f.aggregate === 'formula').map(f => f.name)];
  const schema = {name,key,periods,columns,params,formulas,source:origin.id};
  const model = JSON.stringify(schema);
  const initial = Object.fromEntries(knobs.map(k => [k,parse(fields.get(k),params[k].value,'params.'+k)]));
  const display = (row, cols) => Object.fromEntries(cols.map(k => [k,show(fields.get(k),row[k])]));
  const rowFields = [...inputs,...order.map(f => f.name)];

  function csv(text) {
    if (typeof text !== 'string') fail('CSV','rows','expected CSV text');
    text = text.replace(/^\uFEFF/,'');
    const list = [];
    let row = [], i = 0;
    while (i < text.length) {
      let cell = '';
      if (text[i] === '"') {
        i++;
        for (;;) {
          const j = text.indexOf('"',i);
          if (j < 0) fail('CSV','rows.' + list.length,'unclosed quote');
          cell += text.slice(i,j); i = j+1;
          if (text[i] !== '"') break;
          cell += '"'; i++;
        }
      } else {
        const start = i;
        while (i < text.length && !',\r\n"'.includes(text[i])) i++;
        cell = text.slice(start,i);
      }
      row.push(cell);
      if (text[i] === ',') { if (++i === text.length) row.push(''); continue; }
      if (i < text.length && !'\r\n'.includes(text[i])) fail('CSV','rows.' + list.length,'unexpected quote or text');
      if (text[i] === '\r') i++;
      if (text[i] === '\n') i++;
      list.push(row); row = [];
    }
    if (row.length) list.push(row);
    return list;
  }
  function table(data) {
    if (Array.isArray(data)) return data;
    keys(data, ['format','data'], 'rows');
    if (data.format === 'json') {
      // Validate the original grammar first. Preserve numeric tokens verbatim
      // instead of parsing monetary amounts through binary floating point.
      let rows;
      try {
        if (typeof data.data !== 'string') throw Error();
        JSON.parse(data.data);
        rows = JSON.parse(data.data.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
          t => t[0] === '"' ? t : '"' + t + '"'));
      } catch { fail('JSON','rows','invalid JSON'); }
      if (!Array.isArray(rows)) fail('JSON','rows','expected a record array');
      return rows;
    }
    const matrix = data.format === 'csv' ? csv(data.data) : data.format === 'table' ? data.data : null;
    if (!Array.isArray(matrix)) fail('FORMAT','rows','expected csv, json or table');
    const [header,...body] = matrix;
    if (!Array.isArray(header) || header.length !== inputs.length || inputs.some(k => !header.includes(k)))
      fail('FIELD','rows.header','columns must match schema exactly once');
    return body.map((line,i) => {
      if (!Array.isArray(line) || line.length !== header.length) fail('FIELD','rows.' + i,'wrong cell count');
      return Object.fromEntries(header.map((k,j) => {
        const v = line[j];
        return [k,fields.get(k).type === 'bool' && (v === 'true' || v === 'false') ? v === 'true' : v];
      }));
    });
  }

  const empty = () => Object.fromEntries(sums.map(k => [k,{value:0n,missing:0}]));
  const blank = () => ({rows:new Map(), params:initial, sums:empty(), total:null});
  function add(acc,k,x,sign) {
    if (x === null) acc[k].missing += sign;
    else acc[k].value += sign > 0 ? x : -x;
  }
  const changed = (f, dirty) => f.deps.some(k => dirty.has(k));
  function total(acc,size,p,old,dirty,stats) {
    const out = {...old};
    for (const k of sums) {
      const a = acc[k];
      const value = size && !a.missing ? bound(fields.get(k),a.value,'totals.'+k) : null;
      if (!old || value !== old[k]) { dirty.add(k); out[k] = value; }
    }
    for (const f of order) if (f.aggregate === 'formula' && (!old || changed(f,dirty))) {
      const k = f.name;
      const value = size ? f.calc(out,p,'totals.'+k) : null;
      if (!old || value !== old[k]) { dirty.add(k); out[k] = value; }
      if (stats) stats.aggregates++;
    }
    return out;
  }
  function predicate(where) {
    const filters = Object.entries(object(where,'where')).map(([k,v]) => {
      if (!rowFields.includes(k)) fail('FIELD','where.'+k,'unknown field');
      return [k,parse(fields.get(k),v,'where.'+k)];
    });
    return row => filters.every(([k,v]) => row[k] === v);
  }
  function summarize(rows,p) {
    const acc = empty();
    for (const row of rows) for (const k of sums) add(acc,k,row[k],1);
    return total(acc,rows.length,p,null,new Set());
  }

  // Stage the changed records and totals together. The live map is touched
  // only after the last formula (including aggregate division) succeeds.
  function transact(state, batch) {
    keys(batch,['params','patch','insert','remove','rows'],'batch');
    const rows = state.rows, p = {...state.params}, dirty = new Set();
    if (own(batch,'params')) {
      keys(batch.params,knobs,'params');
      for (const [k,x] of Object.entries(batch.params)) {
        const v = parse(fields.get(k),x,'params.'+k);
        if (p[k] !== v) { p[k] = v; dirty.add(k); }
      }
    }
    const stats = {visited:0,changed:0,formulas:0,aggregates:0};
    const edits = new Map(), replace = own(batch,'rows');
    if (replace && ['insert','patch','remove'].some(k => own(batch,k))) fail('BATCH','rows','cannot combine replacement and edits');
    for (const mode of replace ? ['rows'] : ['insert','patch','remove']) {
      if (!own(batch,mode)) continue;
      const changes = replace ? table(batch.rows) : batch[mode];
      if (!Array.isArray(changes)) fail('TYPE',mode,'expected an array');
      for (let i = 0; i < changes.length; i++) {
        const x = changes[i], path = mode + '.' + i, remove = mode === 'remove';
        if (!remove) keys(x,inputs,path);
        const id = parse(fields.get(key),remove ? x : x[key],path+'.'+key);
        if (edits.has(id) || (mode === 'insert' && rows.has(id))) fail('DUPLICATE',path+'.'+key,'duplicate key ' + id);
        if ((remove || mode === 'patch') && !rows.has(id)) fail('KEY',path,'no record ' + id);
        if (remove) { edits.set(id,null); continue; }
        const r = mode === 'patch' ? {...rows.get(id)} : {};
        for (const k of mode === 'patch' ? Object.keys(x) : inputs) r[k] = parse(fields.get(k),x[k],path+'.'+k);
        edits.set(id,r);
      }
    }
    if (replace || dirty.size) for (const [id,row] of rows)
      if (!edits.has(id)) edits.set(id,replace ? null : {...row});

    const acc = Object.fromEntries(sums.map(k => [k,{...state.sums[k]}]));
    let size = rows.size;
    for (const [id,row] of edits) {
      const old = rows.get(id), modified = new Set(dirty);
      stats.visited++;
      if (!old) size++;
      if (!row) size--;
      if (row && old) for (const k of inputs) if (row[k] !== old[k]) modified.add(k);
      if (row) for (const f of order) {
        const k = f.name;
        if (old && !changed(f,modified)) { row[k] = old[k]; continue; }
        stats.formulas++;
        row[k] = f.calc(row,p,'rows.'+id+'.'+k);
        if (!old || row[k] !== old[k]) modified.add(k);
      }
      if (!old || !row || rowFields.some(k => old[k] !== row[k])) stats.changed++;
      for (const k of sums) if (!old || !row || old[k] !== row[k]) {
        if (old) add(acc,k,old[k],-1);
        if (row) add(acc,k,row[k],1);
      }
    }
    const oldTotal = (size===0)===(rows.size===0) ? state.total : null;
    const all = total(acc,size,p,oldTotal,new Set(dirty),stats);
    const target = replace ? new Map() : rows;
    for (const [id,row] of edits) if (row) target.set(id,row); else target.delete(id);
    return {rows:target,params:p,total:all,sums:acc,stats};
  }

  let sequence = 0;
  const family = new WeakSet();
  function instance(branch, initialState, feed, status, startVersion) {
    label(branch, 'branch');
    let state = initialState, current = feed, mode = status, version = startVersion;
    let generation = ++sequence, ticket = null;
    const select = where => [...state.rows.values()].filter(predicate(where));
    function update(batch,next = current,connection = mode,preflight) {
      // A filtered aggregate or branch delta can overflow even when company totals are valid.
      // Validate only the affected view, keeping the fast unfiltered path in place.
      const proposal = transact(preflight?{...state,rows:new Map(state.rows)}:state,batch);
      if(preflight)preflight(instance(branch,proposal,next,connection,version+1));
      state = proposal;
      current = next; mode = connection; ticket = null;
      return ++version;
    }
    function totals(where = {}) {
      const filtered = Object.keys(object(where,'where')).length;
      return display(filtered ? summarize(select(where),state.params) : state.total, measures);
    }
    function snapshot() {
      return {format:'wl-ledger/1',model,branch,version,source:{...current},status:mode,
        params:display(state.params,knobs),rows:[...state.rows.values()].map(r => display(r,inputs))};
    }
    function readSnapshot(s) {
      if (s?.format !== 'wl-ledger/1' || s.model !== model || s.source?.id !== origin.id ||
          !['embedded','live','offline'].includes(s.status) ||
          !Number.isSafeInteger(s.version) || s.version < 0 || !Array.isArray(s.rows) ||
          !s.params || knobs.some(k => !own(s.params,k)))
        fail('SNAPSHOT','snapshot','incompatible schema or data');
      return {state:transact(blank(),{rows:s.rows,params:s.params}), feed:source(s.source), status:s.status,version:s.version};
    }
    const api = {
      get branch(){return branch;},
      get version(){return version;},
      get generation(){return generation;},
      get params(){return display(state.params,knobs);},
      get schema(){return copy(schema);},
      get source(){return {...current,status:mode};},
      get stats(){return {...state.stats};},
      get size(){return state.rows.size;},
      update(batch,preflight){return update(batch,current,mode,preflight);},
      totals, snapshot,
      rows({where = {},sort,desc = false} = {}) {
        const rows = select(where);
        if (sort !== undefined) {
          if (!rowFields.includes(sort)) fail('FIELD','sort','unknown column');
          rows.sort((a,b) => {
            const u = a[sort], v = b[sort];
            if (u === v) return a[key] < b[key] ? -1 : a[key] === b[key] ? 0 : 1;
            if (u === null || v === null) return u === null ? 1 : -1;
            return (u < v ? -1 : 1) * (desc ? -1 : 1);
          });
        }
        return rows.map(r => display(r,rowFields));
      },
      groups(by,where = {}) {
        const dimensions = Array.isArray(by) ? by : [by];
        if (!dimensions.length || dimensions.some(k => !inputs.includes(k) || measures.includes(k)))
          fail('FIELD','group','expected dimension columns');
        const groups = new Map();
        for (const row of select(where)) {
          const tag = JSON.stringify(display(row,dimensions));
          if (!groups.has(tag)) groups.set(tag, []);
          groups.get(tag).push(row);
        }
        return [...groups.values()].map(g => ({...display(g[0],dimensions),
          ...display(summarize(g,state.params),measures)}));
      },
      trace(k,where = {}) {
        if (!measures.includes(k)) fail('FIELD','trace','expected a measure');
        const graph = {};
        function visit(x) {
          const f = fields.get(x);
          if (own(graph,x)) return;
          graph[x] = {type:f.type,unit:f.unit,currency:f.currency,period:f.period,scale:f.scale,
            precision:f.precision,round:f.round,aggregate:f.aggregate,expr:f.expr,deps:f.deps ?? []};
          for (const dep of f.deps ?? []) visit(dep);
        }
        visit(k);
        return copy({branch,version,source:api.source,graph,params:api.params,
          rows:select(where).map(r => display(r,inputs)),value:totals(where)[k]});
      },
      format(k,value,{fixed = false,group = false,unit = false} = {}) {
        const f = fields.get(k);
        if (!f) fail('FIELD','format','unknown field');
        if (value === null) return '—';
        let s = String(show(f,parse(f,value,k,false),fixed));
        if (numeric(f) && group) {
          const [a,b] = s.split('.');
          s = a.replace(/\B(?=(\d{3})+(?!\d))/g,',') + (b ? '.'+b : '');
        }
        return s + (unit ? f.unit || f.currency || '' : '');
      },
      restore(s) {
        const next = readSnapshot(s);
        state = next.state; current = next.feed; mode = next.status;
        generation = ++sequence; ticket = null;
        return ++version;
      },
      fork(id,s) {
        if (id === branch) fail('BRANCH','branch','choose a different branch name');
        const b = s === undefined ?
          {state:{...state,rows:new Map(state.rows)},feed:current,status:mode,version} : readSnapshot(s);
        return instance(id,b.state,b.feed,b.status,b.version);
      },
      compare(other,where = {}) {
        if (!family.has(other)) fail('BRANCH','branch','incompatible ledger');
        const base = totals(where), target = other.totals(where), delta = {};
        for (const k of measures) {
          const f = fields.get(k);
          delta[k] = base[k] === null || target[k] === null ? null :
            show(f,bound(f,decimal(f,target[k],k)-decimal(f,base[k],k),'delta.'+k));
        }
        return {base,target,delta};
      },
      disconnect() {
        mode = 'offline'; ticket = null; generation = ++sequence;
      },
      push(next,batch,preflight) {
        const s = source(next);
        if (s.id !== current.id || s.version !== current.version + 1 || Date.parse(s.asOf) < Date.parse(current.asOf))
          fail('VERSION','source','expected the next version of the active data source');
        return update(batch,s,'live',preflight);
      },
      request(id) {
        ticket = {id:label(id,'request'),branch,generation,version,sourceId:current.id,sourceVersion:current.version,serial:++sequence};
        return {...ticket};
      },
      receive(token,batch,next) {
        if (!ticket || Object.keys(ticket).some(k => token?.[k] !== ticket[k]))
          fail('STALE','request','unknown, superseded or stale request');
        return next === undefined ? update(batch) : api.push(next,batch);
      }
    };
    family.add(api);
    return Object.freeze(api);
  }
  return instance('main',transact(blank(),{rows:raw}),origin,'embedded',0);
}
