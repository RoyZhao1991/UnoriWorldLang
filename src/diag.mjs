// Source files, spans and diagnostics. A span is [fileIndex, startOffset, endOffset].
export class Diags {
  constructor() { this.files = []; this.list = []; }
  addFile(path, text) { this.files.push({ path, text }); return this.files.length - 1; }
  add(sev, code, sp, msg, help, notes, suggestion) {
    // one report per code+position keeps cascades quiet
    if (this.list.some(d => d.code === code && d.sp[0] === sp[0] && d.sp[1] === sp[1])) return;
    this.list.push({ sev, code, sp, msg, help, notes, suggestion });
  }
  error(code, sp, msg, help, notes, suggestion) { this.add('error', code, sp, msg, help, notes, suggestion); }
  warn(code, sp, msg, help) { this.add('warning', code, sp, msg, help); }
  get errors() { return this.list.filter(d => d.sev === 'error'); }
  pos(sp) {
    const { path, text } = this.files[sp[0]];
    const before = text.slice(0, sp[1]);
    const line = before.split('\n').length, col = sp[1] - (before.lastIndexOf('\n') + 1) + 1;
    return { path, line, col };
  }
  json() {
    return this.list.map(d => {
      const p = this.pos(d.sp), q = this.pos([d.sp[0], d.sp[2], d.sp[2]]);
      return { severity: d.sev, code: d.code, message: d.msg, help: d.help, file: p.path, line: p.line, col: p.col, endLine: q.line, endCol: q.col,
        ...(d.suggestion && { suggestion: d.suggestion }),
        notes: d.notes?.map(n => ({ message: n.msg, ...this.pos(n.sp) })) };
    });
  }
  snippet(sp, label = '') {
    const { path, line, col } = this.pos(sp);
    const src = this.files[sp[0]].text.split('\n')[line - 1] ?? '';
    const n = String(line), pad = ' '.repeat(n.length);
    const len = Math.max(1, Math.min(sp[2] - sp[1], src.length - col + 1));
    return `${pad} --> ${path}:${line}:${col}\n${pad} |\n${n} | ${src}\n${pad} | ${' '.repeat(col - 1)}${'^'.repeat(len)}${label && ' ' + label}`;
  }
  render(limit = 12) {
    const more = this.list.length - limit;
    return this.list.slice(0, limit).map(d => {
      let s = `${d.sev}[${d.code}]: ${d.msg}\n${this.snippet(d.sp)}`;
      for (const n of d.notes ?? []) s += `\n   note: ${n.msg}\n${this.snippet(n.sp)}`;
      if (d.help) s += `\n   = help: ${d.help}`;
      return s;
    }).join('\n\n') + (more > 0 ? `\n\n... and ${more} more` : '');
  }
}

export class CompileError extends Error {
  constructor(diags) { super(diags.render()); this.diags = diags; }
}

export function suggest(name, options) {
  const dist = (a, b) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1].toLowerCase() !== b[j - 1].toLowerCase()));
      row = next;
    }
    return row[b.length];
  };
  let best, bd = Math.max(1, Math.floor(name.length / 3)) + 1;
  for (const o of options) { const d = dist(name, o); if (d < bd) { bd = d; best = o; } }
  return best && `did you mean \`${best}\`?`;
}
