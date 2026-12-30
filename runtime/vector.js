// Optional exact prefix/suffix scan. The two scratch ranges are shared by
// all spans, never alias program memory, and cannot grow beyond 256 KiB total.
// The small Wasm module only sees aligned blocks within the current chunk.
let spanBlocks;
function wordBlocks(a,b,start,lo,hi,backward/*jobranges:start*/,direct/*jobranges:end*/){
  if(!(b instanceof Int32Array)||!(b.buffer instanceof ArrayBuffer)||
      !Number.isSafeInteger(start)||start<0||start+hi>b.length)return 0;/*jobranges:start*/
  if(direct&&b.buffer===direct.source.buffer&&a.buffer===direct.shadow.buffer&&
      hi<=a.length&&hi<=0x1fffffff){
    // Probe 16 words at a time. The caller completes the partial or
    // mismatching block scalarly, preserving the exact dirty boundaries.
    const bytes=(hi-lo)*4&~63;
    const x=a.byteOffset+lo*4,y=b.byteOffset+(start+lo)*4;
    return backward?(bytes-64-direct.scan(bytes-64,-64,-64,x+(hi-lo)*4-bytes,y+(hi-lo)*4-bytes))/4:
      direct.scan(0,bytes,64,x,y)/4;
  }/*jobranges:end*/
  if(spanBlocks===undefined){
    try{
      const code=Uint8Array.of(
        0,97,115,109,1,0,0,0,                  // Wasm v1
        1,8,1,96,3,127,127,127,1,127,3,2,1,0, // scan(i,end,step) -> i32, byte offsets
        5,4,1,1,4,4,                           // memory 4 4
        7,14,2,4,115,99,97,110,0,0,3,109,101,109,2,0, // export scan, mem
        10,48,1,46,0,2,64,3,64,                // body, block, loop
        32,0,32,1,70,13,1,                     // break if i == end
        32,0,253,0,4,0,                        // v128.load i
        32,0,253,0,4,128,128,8,                // v128.load i offset=131072
        253,81,253,83,13,1,                    // break if any lanes differ (xor, any_true)
        32,0,32,2,106,33,0,12,0,               // i += step, continue
        11,11,32,0,11);                        // return i
      const {mem,scan}=new WebAssembly.Instance(new WebAssembly.Module(code)).exports;
      spanBlocks={scratch:new Int32Array(mem.buffer),scan};
    }catch{spanBlocks=null;} // No SIMD or synchronous compilation unavailable.
  }
  if(!spanBlocks)return 0;
  const {scratch,scan}=spanBlocks;
  let matched=0;
  while(hi-lo>=4){
    const n=Math.min(32768,hi-lo)&~3,i=backward?hi-n:lo;
    scratch.set(a.subarray(i,i+n));
    scratch.set(b.subarray(start+i,start+i+n),32768);
    const k=backward?n-4-(scan(n*4-16,-16,-16)>>2):scan(0,n*4,16)>>2;
    matched+=k;
    if(k!==n)break;
    if(backward)hi-=n;else lo+=n;
  }
  return matched;
}

/*jobranges:start*/
// Read-only SIMD over the program and a private copy. The second memory
// replaces the ordinary mirror arrays. Nothing is reserved in user memory.
let dualBlocks;
function dualModule(){
  if(dualBlocks!==undefined)return dualBlocks;
  const body=[0,2,64,3,64,32,0,32,1,70,13,1]; // block, loop, break at end
  for(let off=0;off<64;off+=16){
    body.push(32,0,32,3,106,253,0,2,off,   // v128.load memory 0, shadow + i
      32,0,32,4,106,253,0,66,1,off,        // v128.load memory 1, source + i
      253,81);                              // v128.xor
    if(off)body.push(253,80);               // v128.or
  }
  body.push(253,83,13,1,32,0,32,2,106,33,0,12,0,11,11,32,0,11);
  try{
    dualBlocks=new WebAssembly.Module(Uint8Array.of(
      0,97,115,109,1,0,0,0,
      1,10,1,96,5,127,127,127,127,127,1,127, // scan(i,end,step,shadow,source)
      2,15,2,1,109,1,97,2,0,0,1,109,1,98,2,0,0, // m.a, m.b
      3,2,1,0,7,8,1,4,115,99,97,110,0,0,
      10,body.length+2,1,body.length,...body));
  }catch{dualBlocks=null;}
  return dualBlocks;
}
// Exercise the actual JS→Wasm entry during setup. Cover each word
// alignment and both directions across a block boundary, including an
// equal pair and every possible first mismatch. This also lets engines
// specialize their call adapter before a live frame. Only scratch changes.
function checkScanner(scan,source,shadow){
  const words=16,bytes=words*4;
  const twin=new Int32Array(shadow.buffer,0,words*2);
  for(let start=0;start<words;start++){
    const offset=start*4;
    twin.set(new Int32Array(source.buffer,offset,twin.length));
    if(scan(0,2*bytes,bytes,0,offset)!==2*bytes||scan(bytes,-bytes,-bytes,0,offset)!==-bytes)return false;
    for(let i=0;i<twin.length;i++){
      twin[i]^=1<<(i&31);
      const expected=i<words?0:bytes;
      if(scan(0,2*bytes,bytes,0,offset)!==expected||scan(bytes,-bytes,-bytes,0,offset)!==expected)return false;
      twin[i]^=1<<(i&31);
    }
  }
  twin.fill(0);
  return true;
}
/*jobranges:end*/// Shared by the HUD, paint commands and resident GPU buffers. Compare
// integer words so even packed flags, NaN payloads and -0 survive. A shorter
// stream changes the draw count but its surviving prefix can stay in place.
export class WordSpan {
  constructor(affects){this.affects=affects;}
  /*jobranges:start*/static attachMemory(source,entries){
    const large=entries.filter(([,n])=>Number.isSafeInteger(n)&&n>=16384);
    const words=large.reduce((s,[,n])=>s+n,0);
    if(!words||words>0x1fffffff||!source||!(source.buffer instanceof ArrayBuffer))return;
    const module=dualModule();
    if(!module)return;
    try{
      const pages=Math.ceil(words/16384);
      const shadow=new WebAssembly.Memory({initial:pages,maximum:pages});
      const {scan}=new WebAssembly.Instance(module,{m:{a:shadow,b:source}}).exports;
      if(!checkScanner(scan,source,shadow))return;
      const direct={source,shadow,scan};
      let offset=0;
      for(const [span,n] of large){
        span.data=new Int32Array(shadow.buffer,offset,n);
        span.direct=direct;
        offset+=4*n;
      }
    }catch{} // No multi-memory import or allocation. WordSpan allocates as usual.
  }
  /*jobranges:end*/words=-1;
  data=new Int32Array(0);
  update(src,start,n) {
    const old=this.words, common=Math.min(n,Math.max(0,old));
    this.words=n;
    let lo=0,hi=n;
    // Skip only complete equal blocks. Scalar comparisons below locate the
    // exact first/last word, including tails and arbitrary external writes.
    if(common>=16384&&this.data[0]===src[start])lo=wordBlocks(this.data,src,start,0,common,false/*jobranges:start*/,this.direct/*jobranges:end*/);
    while(lo<common&&this.data[lo]===src[start+lo])lo++;
    if(lo===n&&old===n){this.length=0;return false;}
    if(hi<=common&&hi-lo>=16384&&this.data[hi-1]===src[start+hi-1])
      hi-=wordBlocks(this.data,src,start,lo,hi,true/*jobranges:start*/,this.direct/*jobranges:end*/);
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
