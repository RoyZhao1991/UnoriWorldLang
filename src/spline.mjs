// Natural cubic over nonuniform knots. Factor the tridiagonal system once
// for all ordinates. Store the polynomial in normalized segment coordinates
// so tiny design units don't produce enormous a,b,c coefficients in f32.
export function segments(rows) {
  const n = rows.length, size = rows[0].y.length;
  const h = rows.slice(1).map((p, i) => p.x - rows[i].x);
  const sup = Array(n).fill(0), m = Array.from(rows, () => Array(size).fill(0));
  for (let i = 1; i < n - 1; i++) {
    const a = h[i-1], b = h[i], den = 2*(a+b) - a*sup[i-1];
    sup[i] = b/den;
    for (let k = 0; k < size; k++) {
      const t = rows[i].y[k], delta = (rows[i+1].y[k]-t)/b - (t-rows[i-1].y[k])/a;
      m[i][k] = (6*delta - a*m[i-1][k])/den;
    }
  }
  for (let i = n-2; i > 0; i--) for (let k = 0; k < size; k++) m[i][k] -= sup[i]*m[i+1][k];
  return h.map((width,i) => {
    const d = rows[i].y, a = [], b = [], c = [];
    for (let k = 0; k < size; k++) {
      a.push((m[i+1][k] - m[i][k])*width*width/6);
      b.push(m[i][k]*width*width/2);
      c.push(rows[i+1].y[k] - d[k] - a[k] - b[k]);
    }
    return [a,b,c,d];
  });
}

// Lower into ordinary typed expressions. Shared by mesh baking, Wasm and WGSL.
// A balanced decision tree selects one polynomial. No per-frame fitting.
export function spline(name, rows, fail) {
  const sp = name.sp, dims = rows[0].y.length, type = dims === 1 ? 'f32' : 'vec'+dims;
  const node = (k, data) => ({k, sp, ...data});
  const id = name => node('name', {name}), ty = name => node('tname',{name});
  const bin = (op,a,b) => node('bin',{op,a,b});
  const lit = v => node('float',{v: Math.fround(v)});
  const vec = v => dims === 1 ? lit(v[0]) : node('call',{f:id(type),args:v.map(lit)});
  const block = (...body) => node('block',{body});
  const ret = e => node('return',{e});
  const branch = (c,a,b=null) => node('if',{c,a,b});
  const polys = segments(rows);
  function tree(l,r) {
    if (l+1 === r) {
      const h = rows[r].x - rows[l].x;
      if (![1/h,h,...polys[l].flat()].every(x => Number.isFinite(Math.fround(x)))) fail('spline coefficients exceed f32 range', rows[l]);
      const u = bin('*',bin('-',id('t'),lit(rows[l].x)),lit(1/h));
      const value = polys[l].map(vec).reduce((v,b) => bin('+',bin('*',v,id('u')),b));
      return block(node('let',{name:'u',nsp:sp,mut:false,tyx:null,e:u}),ret(value));
    }
    const mid = (l+r)>>1;
    return block(branch(bin('<',id('t'),lit(rows[mid].x)),tree(l,mid),tree(mid,r)));
  }
  const last = rows.at(-1);
  const body = block(branch(bin('<=',id('t'),lit(rows[0].x)),block(ret(vec(rows[0].y)))),
    branch(bin('>=',id('t'),lit(last.x)),block(ret(vec(last.y)))),...tree(0,rows.length-1).body);
  return {k:'fn',name:name.v,nsp:sp,params:[{name:'t',tyx:ty('f32'),sp}],retx:ty(type),body};
}
