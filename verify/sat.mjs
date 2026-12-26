// Conflict-driven SAT solver (untrusted). Returns a model, or a refutation that verify/rup.mjs checks, or null when the budget runs out.
// The budget counts clause visits rather than time, so an answer does not depend on how busy the machine is.
export function solve(nVars, input, budget = 2e8) {
  let work = 0;
  const val = new Int8Array(nVars + 1), level = new Int32Array(nVars + 1), reason = Array(nVars + 1).fill(null), phase = new Int8Array(nVars + 1).fill(-1), act = new Float64Array(nVars + 1), seen = new Uint8Array(nVars + 1);
  const watch = Array.from({ length: 2 * nVars + 2 }, () => []), at = l => l > 0 ? 2 * l : -2 * l + 1, value = l => l > 0 ? val[l] : -val[-l], trail = [], lims = [], proof = []; let head = 0, inc = 1;
  const heap = [], pos = new Int32Array(nVars + 1).fill(-1), less = (a, b) => act[a] > act[b];
  const up = i => { const x = heap[i]; while (i > 0) { const p = (i - 1) >> 1; if (!less(x, heap[p])) break; heap[i] = heap[p]; pos[heap[i]] = i; i = p; } heap[i] = x; pos[x] = i; };
  const down = i => { const x = heap[i]; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && less(heap[c + 1], heap[c])) c++; if (!less(heap[c], x)) break; heap[i] = heap[c]; pos[heap[i]] = i; i = c; } heap[i] = x; pos[x] = i; };
  const insert = v => { if (pos[v] < 0) { heap.push(v); up(heap.length - 1); } }, pop = () => { const x = heap[0], y = heap.pop(); pos[x] = -1; if (heap.length) { heap[0] = y; pos[y] = 0; down(0); } return x; };
  const set = (l, why) => { const v = Math.abs(l); val[v] = l > 0 ? 1 : -1; level[v] = lims.length; reason[v] = why; trail.push(l); };
  const propagate = () => {
    while (head < trail.length) {
      const f = -trail[head++], list = watch[at(f)]; let keep = 0; work += list.length;
      for (let i = 0; i < list.length; i++) {
        const c = list[i]; if (c[0] === f) { c[0] = c[1]; c[1] = f; } if (value(c[0]) === 1) { list[keep++] = c; continue; }
        let k = 2; while (k < c.length && value(c[k]) === -1) k++; if (k < c.length) { c[1] = c[k]; c[k] = f; watch[at(c[1])].push(c); continue; }
        list[keep++] = c; if (value(c[0]) === -1) { while (++i < list.length) list[keep++] = list[i]; list.length = keep; return c; } set(c[0], c);
      }
      list.length = keep;
    }
    return null;
  };
  const undo = n => { const to = lims[n]; while (trail.length > to) { const v = Math.abs(trail.pop()); phase[v] = val[v]; val[v] = 0; insert(v); } lims.length = n; head = to; };
  const unsat = () => { proof.push([]); return { sat: false, proof }; };
  for (const c0 of input) { const c = [...new Set(c0)]; if (c.some(l => c.includes(-l) || (value(l) === 1))) continue; const d = c.filter(l => value(l) !== -1); if (!d.length) return unsat(); if (d.length === 1) { set(d[0], null); if (propagate()) return unsat(); } else { watch[at(d[0])].push(d); watch[at(d[1])].push(d); } }
  if (propagate()) return unsat(); for (let v = 1; v <= nVars; v++) insert(v);
  const luby = i => { let k = 1; while ((1 << k) - 1 < i) k++; return (1 << k) - 1 === i ? 1 << (k - 1) : luby(i - (1 << (k - 1)) + 1); };
  for (let conflicts = 0, run = 1, left = 100; ;) {
    let c = propagate(); if (work > budget) return null;
    if (c) {
      if (!lims.length) return unsat(); conflicts++;
      const learnt = [0]; let open = 0, i = trail.length, p = 0; const marked = [];
      do { for (const l of c) { const v = Math.abs(l); if (l === p || seen[v] || !level[v]) continue; seen[v] = 1; marked.push(v); act[v] += inc; if (act[v] > 1e100) { for (let k = 1; k <= nVars; k++) act[k] *= 1e-100; inc *= 1e-100; } if (pos[v] >= 0) up(pos[v]); level[v] === lims.length ? open++ : learnt.push(l); }
        while (!seen[Math.abs(trail[--i])]); p = trail[i]; c = reason[Math.abs(p)]; seen[Math.abs(p)] = 0; open--; } while (open > 0);
      learnt[0] = -p; for (const v of marked) seen[v] = 0; proof.push([...learnt]);
      let back = 0; for (let k = 1; k < learnt.length; k++) { const L = level[Math.abs(learnt[k])]; if (L > back) { back = L; [learnt[1], learnt[k]] = [learnt[k], learnt[1]]; } }
      undo(back); if (learnt.length > 1) { watch[at(learnt[0])].push(learnt); watch[at(learnt[1])].push(learnt); } set(learnt[0], learnt.length > 1 ? learnt : null); inc /= 0.95; left--;
    } else {
      if (left <= 0 && lims.length) { left = 100 * luby(++run); undo(0); continue; }
      let v = 0; while (heap.length && val[v = pop()]) v = 0; if (!v || val[v]) return { sat: true, model: val };
      lims.push(trail.length); set(phase[v] > 0 ? v : -v, null);
    }
  }
}
