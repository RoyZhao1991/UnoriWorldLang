// Drives a real Chrome in a throwaway profile over the DevTools protocol. Uses only Node built-ins.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const wait = ms => new Promise(r => setTimeout(r, ms));

export async function launch({ width = 1280, height = 720, software = false, developer = true, flags = [] } = {}) {
  if (!CHROME) throw new Error('Chrome not found; set CHROME=/path/to/chrome');
  const profile = mkdtempSync(join(tmpdir(), 'worldlang-chrome-'));
  const child = spawn(CHROME, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--mute-audio', ...flags, ...(developer ? ['--enable-webgpu-developer-features'] : []), ...(software ? ['--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--disable-gpu-watchdog'] : []), `--window-size=${width},${height}`, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const reap = () => child.kill(); process.on('exit', reap);
  const base = await new Promise((ok, no) => { let s = ''; child.stderr.on('data', d => { s += d; const m = /ws:\/\/([^/]+)\//.exec(s); if (m) ok(m[1]); }); child.on('exit', () => no(new Error('Chrome exited early: ' + s.slice(-500)))); });
  const close = async () => { process.off('exit', reap); const gone = new Promise(r => child.on('exit', r)); child.kill(); await Promise.race([gone, wait(3000)]); await wait(200); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  const page = async url => {
    const t = await (await fetch(`http://${base}/json/new?about:blank`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0; const pend = new Map(), log = [];
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.no(new Error(d.error.message)) : p.ok(d.result); } else if (d.method === 'Runtime.consoleAPICalled') log.push({ type: d.params.type, text: d.params.args.map(a => a.value ?? a.description).join(' ') }); else if (d.method === 'Runtime.exceptionThrown') log.push({ type: 'exception', text: d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text }); };
    const cdp = (method, params = {}, limit = 30000) => new Promise((ok, no) => {
      const n = ++id, t = setTimeout(() => { pend.delete(n); no(new Error(`${method} did not answer in ${limit} ms: ${String(params.expression ?? '').slice(0, 120)}`)); }, limit);
      pend.set(n, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } }); ws.send(JSON.stringify({ id: n, method, params }));
    });
    await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await cdp('Page.bringToFront'); await cdp('Page.navigate', { url });
    const ev = async (expression, limit) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, limit); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const P = {
      log, cdp, ev, errors: () => log.filter(l => l.type === 'error' || l.type === 'exception'),
      async ready(ms = 20000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(50)) { const x = log.find(l => l.type === 'exception'); if (x) throw new Error('page exception: ' + x.text); if (await ev('!!window.wl?.ready')) return P; const e = await ev('document.getElementById("boot")?.className === "err" && document.getElementById("boot").textContent'); if (e) throw new Error(e); } throw new Error('timed out loading: ' + JSON.stringify(log)); },
      async shot(path) { const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); const b = Buffer.from(data, 'base64'); if (path) writeFileSync(path, b); return b; },
      // RGBA bytes of one freshly rendered frame, copied from the GPU. Sent in chunks: Node's WebSocket stalls on multi-megabyte messages.
      async pixels(alpha = 0) {
        const n = await ev(`wl.pixels(${alpha}).then(d=>(window.__px=d).length)`), step = 393216, parts = [];
        for (let i = 0; i < n; i += step) parts.push(ev(`(()=>{const d=__px.subarray(${i},${i + step});let s='';for(let i=0;i<d.length;i+=32768)s+=String.fromCharCode(...d.subarray(i,i+32768));return btoa(s)})()`));
        return Buffer.concat((await Promise.all(parts)).map(x => Buffer.from(x, 'base64')));
      },
      // Apple GPUs shade a few edge pixels differently in the first 1-2 heavy frames of a new device (SwiftShader does not), so exact comparisons settle first.
      async settle() { for (let i = 0; i < 3; i++) await ev('wl.pixels(0).then(d=>d.length)'); },
      async until(expression, ms = 8000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await wait(40)) if (await ev(expression)) return true; return false; },
      key: (code, down) => cdp('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.replace(/^Key/, '').toLowerCase() }),
      mouse: (type, x, y, o = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'none', ...o }), close: () => cdp('Page.close').catch(() => {}),
    }; return P;
  };
  return { page, close, wait };
}
export const stats = b => { let s = 0, s2 = 0; const n = b.length / 4, seen = new Set(); for (let i = 0; i < b.length; i += 4) { const l = 0.2126 * b[i] + 0.7152 * b[i + 1] + 0.0722 * b[i + 2]; s += l; s2 += l * l; if (i % 64 === 0) seen.add((b[i] >> 3) << 10 | (b[i + 1] >> 3) << 5 | b[i + 2] >> 3); } const m = s / n; return { mean: +m.toFixed(2), std: +Math.sqrt(s2 / n - m * m).toFixed(2), colours: seen.size }; };
export const diff = (a, b) => { let s = 0, over = 0, max = 0, se = 0; const n = a.length / 4; for (let i = 0; i < a.length; i += 4) { const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])); for (let k = 0; k < 3; k++) se += (a[i + k] - b[i + k]) ** 2; s += d; if (d > 16) over++; if (d > max) max = d; } return { meanAbs: +(s / n).toFixed(3), pctOver16: +(100 * over / n).toFixed(3), max, psnr: se ? +(10 * Math.log10(255 * 255 * n * 3 / se)).toFixed(2) : null }; };
