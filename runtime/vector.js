// Shared by the HUD, paint commands and resident GPU buffers. Compare
// integer words so even packed flags, NaN payloads and -0 survive. A shorter
// stream changes the draw count but its surviving prefix can stay in place.
export class WordSpan {
  constructor(affects){this.affects=affects;}
  words=-1;
  data=new Int32Array(0);
  update(src,start,n) {
    const old=this.words, common=Math.min(n,Math.max(0,old));
    this.words=n;
    let lo=0,hi=n;
    while(lo<common&&this.data[lo]===src[start+lo])lo++;
    if(lo===n&&old===n){this.length=0;return false;}
    if(hi<=common)while(hi>lo&&this.data[hi-1]===src[start+hi-1])hi--;
    // Inspect only a changed span, before overwriting the old words.
    if(this.affects)this.significant=n!==old||this.affects(this.data,src,start,lo,hi);
    if(n>this.data.length){
      const data=new Int32Array(Math.max(n,2*this.data.length));
      data.set(this.data.subarray(0,lo));this.data=data;
    }
    if(hi>lo)this.data.set(src.subarray(start+lo,start+hi),lo);
    this.first=lo;this.length=hi-lo;
    return true;
  }
}

// One command decoder for the compiler, CLI and browser. The browser retains SVG
// elements by drawing order, so a changed counter need not rebuild the diagram.
export function drainCommands(i32, f32, L, strings, layer) {
  let p = L.cmd.addr >> 2;
  const end = p + i32[L.cmd_n.addr >> 2], prints = [], hud = [];
  i32[L.cmd_n.addr >> 2] = 0;
  let cur = null;
  while (p < end) switch (f32[p++]) {
    case 1: case 8: case 9: case 10: {
      const code = f32[p - 1], shape = code === 1 ? 'rect' : code === 8 ? 'line' : code === 9 ? 'curve' : 'radial';
      const n = code === 9 ? 13 : code === 10 ? 11 : 9;
      if (layer) layer.shape(shape, f32, p, n);
      else hud.push({ [shape]: Array.from(f32.subarray(p, p + n)) });
      p += n; break;
    }
    case 2: cur = { text: '', pos: p }; p += 8; break;
    case 7: cur = { text: '' }; break;
    case 3: cur.text += strings[f32[p++]]; break;
    case 4: cur.text += i32[p++]; break;
    case 5: cur.text += f32[p].toFixed(f32[p + 1]); p += 2; break;
    case 6:
      if (cur.pos === undefined) prints.push(cur.text);
      else if (layer) layer.text(cur.text, f32, cur.pos);
      else hud.push({ text: cur.text, at: Array.from(f32.subarray(cur.pos, cur.pos + 8)) });
      break;
    default: throw new Error('Unknown drawing command');
  }
  layer?.finish();
  return { prints, hud };
}

export function vectorLayer(svg) {
  const create = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
  const defs = svg.appendChild(create('defs'));
  let cursor = 1, gradient = 0;
  const cache = [];
  function same(kind, v, p, n) {
    const index = cursor - 1;
    let old = cache[index];
    if (old?.kind === kind) {
      let i = 0;
      while (i < n && old.data[i] === v[p+i]) i++;
      if (i === n) { cursor++; return true; }
      old.data.set(v.subarray(p+i, p+n), i);
    } else cache[index] = { kind, data: v.slice(p,p+n) };
    return false;
  }
  function next(tag) {
    const old = svg.children[cursor++];
    if (old?.localName === tag) return old;
    const el = create(tag);
    if (old) old.replaceWith(el); else svg.append(el);
    return el;
  }
  function attr(el, key, v) {
    const s = String(v);
    if (el.getAttribute(key) !== s) el.setAttribute(key, s);
  }
  const color = (v, p) => `rgba(${v[p]*255},${v[p+1]*255},${v[p+2]*255},${v[p+3]})`;
  return {
    shape(kind, v, p, n) {
      if (kind === 'radial') {
        const id = 'r' + cursor;
        let paint = defs.children[gradient++];
        if (paint?.id !== id) {
          const g = create('radialGradient');
          g.id = id;
          for (const offset of [0,1]) {
            const stop = g.appendChild(create('stop'));
            stop.setAttribute('offset', offset);
          }
          if (paint) paint.replaceWith(g); else defs.append(g);
          paint = g;
          cache[cursor - 1] = undefined;
          same(kind, v, p, n);
        } else if (same(kind, v, p, n)) return;
        const node = next('circle');
        attr(node, 'cx', v[p]); attr(node, 'cy', v[p+1]); attr(node, 'r', Math.max(0,v[p+2]));
        attr(paint.firstElementChild, 'stop-color', color(v,p+3));
        attr(paint.lastElementChild, 'stop-color', color(v,p+7));
        attr(node, 'fill', 'url(#' + id + ')');
        return;
      }
      if (same(kind, v, p, n)) return;
      const e = next(kind === 'curve' ? 'path' : kind);
      if (kind === 'rect') {
        const w = v[p+2], h = v[p+3];
        attr(e, 'x', v[p] + Math.min(w, 0)); attr(e, 'y', v[p+1] + Math.min(h, 0));
        attr(e, 'width', Math.abs(w)); attr(e, 'height', Math.abs(h));
        attr(e, 'fill', color(v,p+4)); attr(e, 'rx', Math.max(0, v[p+8]));
        return;
      }
      if (kind === 'line') {
        attr(e, 'x1', v[p]); attr(e, 'y1', v[p+1]); attr(e, 'x2', v[p+2]); attr(e, 'y2', v[p+3]);
      } else {
        attr(e, 'd', `M${v[p]} ${v[p+1]} C${v[p+2]} ${v[p+3]} ${v[p+4]} ${v[p+5]} ${v[p+6]} ${v[p+7]}`);
        p += 4;
      }
      attr(e, 'fill', 'none'); attr(e, 'stroke-width', Math.max(0, v[p+4])); attr(e, 'stroke', color(v,p+5));
    },
    text(s, v, p) {
      const index = cursor - 1;
      if (same('text', v, p, 8)) {
        const el = svg.children[index + 1];
        if (el.textContent !== s) el.textContent = s;
        return;
      }
      const e = next('text');
      attr(e, 'x', v[p]); attr(e, 'y', v[p+1]); attr(e, 'font-size', v[p+2]);
      attr(e, 'fill', color(v,p+3)); attr(e, 'text-anchor', ['start','middle','end'][v[p+7]*2] ?? 'start');
      if (e.textContent !== s) e.textContent = s;
    },
    finish() {
      while (svg.childElementCount > cursor) svg.lastElementChild.remove();
      while (defs.childElementCount > gradient) defs.lastElementChild.remove();
      cache.length = cursor - 1;
      cursor = 1; gradient = 0;
    },
  };
}
