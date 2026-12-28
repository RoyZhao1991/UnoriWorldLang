// Tokens: id, int, float, color, str, op, nl, eof. Newlines end statements except inside ( ) and [ ],
// after an operator or comma, and before a line that starts with an operator or `.`.
const OPS = ['<<=', '>>=', '...', '=>', '->', '..', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '<<', '>>',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '(', ')', '[', ']', '{', '}', ',', ':', ';', '.', '@'];
// Preserve longest-match order without scanning unrelated punctuation.
const BY_FIRST = Object.create(null);
for (const op of OPS) (BY_FIRST[op[0]] ??= []).push(op);
const UNITS = { s: 1, ms: 1e-3, deg: Math.PI / 180, hz: 1, m: 1 };
const CONT_AFTER = new Set(['=>', '->', '..', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '<<', '>>', '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', ',', ':', '.', '(', '[']);
const CONT_BEFORE = new Set(['==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '+', '-', '*', '/', '%', '<', '>', '&', '|', '^', '.', ')', ']']);

export function lex(text, file, diags, base = 0, end = text.length) {
  const toks = [], stack = [];
  let i = base;
  const push = (k, v, s) => toks.push({ k, v, sp: [file, s, i] });
  while (i < end) {
    const c = text[i], s = i;
    if (c === '\n') { i++; if (stack.at(-1) !== '(' && stack.at(-1) !== '[' && toks.length && toks.at(-1).k !== 'nl') push('nl', '\n', s); continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < end && text[i] !== '\n') i++; continue; }
    if (/[A-Za-z_]/.test(c)) { while (i < end && /[A-Za-z0-9_]/.test(text[i])) i++; push('id', text.slice(s, i), s); continue; }
    if (/[0-9]/.test(c)) {
      const m = /^(0x[0-9a-fA-F_]+|[0-9][0-9_]*(\.[0-9][0-9_]*)?([eE][+-]?[0-9]+)?)([A-Za-z]+)?/.exec(text.slice(i, i + 64));
      i += m[0].length;
      const num = m[1].replaceAll('_', '');
      if (m[4]) {
        if (!(m[4] in UNITS)) diags.error('E0102', [file, s, i], `unknown unit \`${m[4]}\``, 'units are s, ms, deg, hz and m; identifiers cannot start with a digit');
        push('float', Number(num) * (UNITS[m[4]] ?? 1), s); toks.at(-1).unit = m[4];
      } else if (m[2] || m[3]) push('float', Number(num), s);
      else {
        if (Number(num) > (num.startsWith('0x') ? 0xffffffff : 0x80000000)) diags.error('E0103', [file, s, i], 'integer literal does not fit in i32');
        push('int', Number(num), s);
      }
      continue;
    }
    if (c === '#') {
      const m = /^#([0-9a-fA-F]{6})\b/.exec(text.slice(i, i + 8));
      i += m ? 7 : 1;
      if (!m) diags.error('E0104', [file, s, i], 'colour literals are `#rrggbb`');
      const lin = h => { const x = parseInt(h, 16) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
      push('color', m ? [0, 2, 4].map(k => lin(m[1].slice(k, k + 2))) : [0, 0, 0], s);
      continue;
    }
    if (c === '"') {
      i++;
      while (i < end && text[i] !== '"' && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1;
      if (text[i] !== '"') diags.error('E0101', [file, s, i], 'unterminated string');
      else i++;
      push('str', text.slice(s + 1, i - 1), s);
      continue;
    }
    const candidates = BY_FIRST[c];
    const op = candidates?.length === 1 && candidates[0].length === 1
      ? candidates[0] : candidates?.find(o => text.startsWith(o, i));
    if (!op) { i++; diags.error('E0100', [file, s, i], `unexpected character \`${c}\``); continue; }
    i += op.length;
    if (op === '(' || op === '[' || op === '{') stack.push(op);
    if (op === ')' || op === ']' || op === '}') stack.pop();
    push('op', op, s);
  }
  i = end;
  push('nl', '\n', end); push('eof', '', end);
  return toks.filter((t, k) => {
    if (t.k !== 'nl') return true;
    const a = toks[k - 1], b = toks[k + 1];
    return !(a?.k === 'op' && CONT_AFTER.has(a.v)) && !(b?.k === 'op' && CONT_BEFORE.has(b.v));
  });
}
