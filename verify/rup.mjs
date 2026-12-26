// Certificate checker. A refutation of a clause set is a list of clauses, each of which follows from the earlier ones by unit propagation
// (reverse unit propagation), ending in the empty clause. This file is all that has to be right for an "unsatisfiable" answer; the solver is not trusted.
export function checkRefutation(nVars, clauses, proof) {
  const val = new Int8Array(nVars + 1), trail = [], watch = Array.from({ length: 2 * nVars + 2 }, () => []), at = l => l > 0 ? 2 * l : -2 * l + 1, value = l => l > 0 ? val[l] : -val[-l];
  let head = 0; const set = l => { val[Math.abs(l)] = l > 0 ? 1 : -1; trail.push(l); };
  const propagate = () => { // false on conflict
    while (head < trail.length) {
      const f = -trail[head++], list = watch[at(f)]; let keep = 0;
      for (let i = 0; i < list.length; i++) {
        const c = list[i]; if (c[0] === f) { c[0] = c[1]; c[1] = f; } if (value(c[0]) === 1) { list[keep++] = c; continue; }
        let k = 2; while (k < c.length && value(c[k]) === -1) k++;
        if (k < c.length) { c[1] = c[k]; c[k] = f; watch[at(c[1])].push(c); continue; }
        list[keep++] = c; if (value(c[0]) === -1) { while (++i < list.length) list[keep++] = list[i]; list.length = keep; return false; } set(c[0]);
      }
      list.length = keep;
    }
    return true;
  };
  const undo = n => { while (trail.length > n) val[Math.abs(trail.pop())] = 0; head = n; };
  const add = lits => { // returns false once the set is refuted at the top level
    const c = [...new Set(lits)]; if (c.some(l => c.includes(-l))) return true; c.sort((a, b) => (value(b) !== -1) - (value(a) !== -1)); // two non-false literals first, if there are any
    if (!c.length || value(c[0]) === -1) return false; if (c.length > 1) { watch[at(c[0])].push(c); watch[at(c[1])].push(c); }
    if ((c.length === 1 || value(c[1]) === -1) && value(c[0]) === 0) { set(c[0]); return propagate(); } return true;
  };
  for (const c of clauses) if (!add(c)) return true;
  for (const c of proof) {
    const base = trail.length; let conflict = false; for (const l of c) { if (value(l) === 1) { conflict = true; break; } if (value(l) === 0) set(-l); }
    if (!conflict && propagate()) return false; undo(base); // not implied: the certificate is invalid
    if (!add(c)) return true;
  }
  return false;
}
