// Text form of the typed IR for `wl inspect --ir`.
const ex = e => e.o === 'c' ? `${Object.is(e.v, -0) ? '-0' : e.v}${e.t === 'f32' ? 'f' : ''}` : e.o === 'l' ? '%' + e.id : e.o === 'u' ? `${e.op}(${ex(e.a)})` : e.o === 'b' ? `${e.op}(${ex(e.a)}, ${ex(e.b)})` : e.o === 'ld' ? `load.${e.t}[${ex(e.a)} + ${e.off}]` : `select(${ex(e.c)}, ${ex(e.a)}, ${ex(e.b)})`;
const list = (l, d) => l.map(s => st(s, d)).join('');
function st(s, d) {
  const I = '  '.repeat(d);
  switch (s.o) {
    case 'set': return `${I}%${s.id}: ${s.e.t} = ${ex(s.e)}\n`; case 'st': return `${I}store.${s.t}[${ex(s.a)} + ${s.off}] = ${ex(s.e)}\n`;
    case 'if': return `${I}if ${ex(s.c)} {\n${list(s.th, d + 1)}${I}}${s.el.length ? ` else {\n${list(s.el, d + 1)}${I}}` : ''}\n`;
    case 'for': return `${I}for %${s.v} in ${ex(s.lo)}..${ex(s.hi)} break=@${s.brk} continue=@${s.cont} {\n${list(s.body, d + 1)}${I}}\n`; case 'loop': return `${I}loop break=@${s.brk} continue=@${s.cont} {\n${list(s.body, d + 1)}${I}}\n`;
    case 'block': return `${I}block @${s.lab} {\n${list(s.body, d + 1)}${I}}\n`; case 'br': return `${I}br @${s.lab}\n`; case 'ret': return `${I}return ${s.es.map(ex).join(', ')}\n`;
    case 'call': return `${I}${s.outs.length ? s.outs.map(o => '%' + o).join(', ') + ' = ' : ''}call ${s.fn.name}(${s.args.map(ex).join(', ')})\n`;
    case 'chk': return `${I}check ${ex(s.i)} in 0..${s.n}  #${s.site}\n`; case 'nz': return `${I}check ${ex(s.e)} != 0  #${s.site}\n`; case 'ovf': return `${I}check ${ex(s.a)} / ${ex(s.b)} fits i32  #${s.site}\n`; case 'trap': return `${I}trap #${s.site}\n`;
  }
}
export const dumpIr = m => m.funcs.map(f => `fn ${f.name}(${f.locals.slice(0, f.params).map((t, i) => `%${i}: ${t}`).join(', ')})${f.results.length ? ` -> (${f.results.join(', ')})` : ''} {${f.src ? '' : '  // driver'}\n${list(f.body, 1)}}\n`).join('\n');
