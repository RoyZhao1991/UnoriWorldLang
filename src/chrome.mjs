// Drives a real Chrome in a throwaway profile over the DevTools protocol. Uses only Node built-ins.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const CHROME = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const wait = ms => new Promise(r => setTimeout(r, ms));

// A competing browser startup can leave Chrome silent before the DevTools
// endpoint exists. Retry that stage only. Never replay page or scene actions.
class StartupError extends Error {}
async function startBrowser(args, timeout) {
  const {width,height,software,developer,flags} = args;
  const profile = mkdtempSync(join(tmpdir(), 'worldlang-chrome-'));
  const {WL_KEY_PASS, ...env} = process.env;
  const child = spawn(CHROME, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--mute-audio', ...flags, ...(developer ? ['--enable-webgpu-developer-features'] : []), ...(software ? ['--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--disable-gpu-watchdog'] : []), `--window-size=${width},${height}`, `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  const reap = () => child.kill(); process.on('exit', reap);
  // Crash reporting and updater descendants can inherit stderr long after
  // the browser exits. Own the pipe for exactly the browser's lifetime.
  child.once('exit', () => child.stderr.destroy());
  const close = async () => {
    process.off('exit', reap);
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const gone = new Promise(r => child.once('exit', r));
      child.kill();
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
      await gone;
      clearTimeout(timer);
    }
    // A renderer can finish flushing its profile after the browser process exits.
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const base = await new Promise((resolve, reject) => {
      let tail = '';
      const finish = (fn, value) => {
        clearTimeout(timer);
        child.stderr.off('data', read);
        child.off('exit', early);
        child.off('error', fail);
        child.stderr.resume();
        fn(value);
      };
      const fail = err => finish(reject, err);
      const early = (code,signal) => fail(new StartupError('Chrome exited early ('+
        (signal ?? 'status '+code)+')'+(tail.trim()?': '+tail.trim().slice(-500):'')));
      const read = data => {
        tail = (tail + data).slice(-4096);
        const match = /DevTools listening on ws:\/\/([^/]+)\//.exec(tail);
        if (match) finish(resolve, match[1]);
      };
      const timer = setTimeout(() => fail(new StartupError(`Chrome did not publish its DevTools endpoint in ${timeout} ms: ${tail.slice(-500)}`)), timeout);
      child.stderr.on('data', read);
      child.once('error', fail);
      child.once('exit', early);
    });
    return {base, close};
  } catch (err) {
    await close();
    throw err;
  }
}

export async function launch({ width = 1280, height = 720, software = false, developer = true, flags = [], startupTimeout = 20000 } = {}) {
  if (!CHROME) throw new Error('Chrome not found; set CHROME=/path/to/chrome');
  const args = {width,height,software,developer,flags};
  const {base,close} = await startBrowser(args, startupTimeout).catch(err => {
    if (!(err instanceof StartupError)) throw err;
    return startBrowser(args, startupTimeout);
  });
  const page = async url => {
    const response = await fetch(`http://${base}/json/new?about:blank`, {
      method: 'PUT', signal: AbortSignal.timeout(startupTimeout),
    });
    if (!response.ok) throw Error('DevTools target creation returned HTTP ' + response.status);
    const target = await response.json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok,no) => {
      const timer = setTimeout(() => {
        no(Error(`DevTools WebSocket did not open in ${startupTimeout} ms`));
        ws.close();
      }, startupTimeout);
      ws.onopen = () => { clearTimeout(timer); ok(); };
      ws.onerror = () => { clearTimeout(timer); no(Error('DevTools WebSocket failed to open')); };
    });
    let id = 0; const pend = new Map(), log = [];
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.no(new Error(d.error.message)) : p.ok(d.result); } else if (d.method === 'Runtime.consoleAPICalled') log.push({ type: d.params.type, text: d.params.args.map(a => a.value ?? a.description).join(' ') }); else if (d.method === 'Runtime.exceptionThrown') log.push({ type: 'exception', text: d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text }); };
    const cdp = (method, params = {}, limit = 30000) => new Promise((ok, no) => {
      const n = ++id, t = setTimeout(() => { pend.delete(n); no(new Error(`${method} did not answer in ${limit} ms: ${String(params.expression ?? '').slice(0, 120)}`)); }, limit);
      pend.set(n, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } }); ws.send(JSON.stringify({ id: n, method, params }));
    });
    await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await cdp('Page.bringToFront'); await cdp('Page.navigate', { url });
    const ev = async (expression, limit) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, limit); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const P = {
      // Optional diagnostics on this disposable test page only.
      onTrace(receive){
        const listen=({data})=>{
          if(!data.includes('Tracing.'))return;
          const {method,params}=JSON.parse(data);
          if(method?.startsWith('Tracing.'))receive(method,params);
        };
        ws.addEventListener('message',listen);
        return ()=>ws.removeEventListener('message',listen);
      },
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

// Both offline execution and preflight must wait for the same host clock,
// GPU queue and runtime diagnostics. Never return state from a trapped page.
export async function withManualPage(html,run,{chunks,releasePage}={}) {
  const dir = mkdtempSync(join(tmpdir(),'wl-check-'));
  const file = join(dir,'index.html');
  let browser,server;
  try {
    let url=pathToFileURL(file).href;
    if(chunks?.size) {
      const {createServer}=await import('node:http');
      server=createServer((req,res)=>{
        const path=req.url.split('?')[0];
        if(path==='/'){res.setHeader('Content-Type','text/html'); res.end(html);}
        else if(chunks.has(path.slice(1)))res.end(chunks.get(path.slice(1)));
        else {res.writeHead(204);res.end();}
      });
      await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
      url='http://127.0.0.1:'+server.address().port+'/';
    }else writeFileSync(file,html);
    browser = await launch({developer:false,width:960,height:540});
    const p = await browser.page(url+'?manual=1&size=960x540');
    await p.ready(45000);
    const result=await run(p);
    await p.ev('wl.renderer?.device.queue.onSubmittedWorkDone()');
    const errors = [...p.errors(), ...await p.ev('wl.renderer?.errors ?? []')];
    const trap = await p.ev('wl.trap || (wl.lost ? "GPU device lost" : null)');
    if (trap || errors.length) throw Error('Web validation failed: '+JSON.stringify(trap || errors));
    if (releasePage !== undefined) {
      await p.close();
      html = releasePage;
      if (!server) writeFileSync(file,html);
      const released = await browser.page(url+'?release-check=1&size=960x540');
      await released.ready(45000);
      if (released.errors().length || await released.ev('!document.getElementById("trap").hidden || !!wl.prog'))
        throw Error('Release validation failed: '+JSON.stringify(released.errors()));
    }
    return result;
  } finally {
    try {await browser?.close()} finally {server?.close();rmSync(dir,{recursive:true,force:true})}
  }
}

// Compile and draw with a real default adapter before replacing a web output.
export function checkPage(html,chunks,releasePage) {
  return withManualPage(html,async p=>{
    if(await p.ev('wl.prog.sections.detail?.all().then(()=>wl.prog.sections.detail.stats.failed)'))throw Error('Invalid detail pages');
    const scenes=await p.ev('wl.prog.meta.scenes?.rows.length ?? 0');
    for(let id=1;id<scenes;id++)if(!await p.ev('wl.checkScene('+id+')'))
      throw Error('Scene preflight failed for '+id);
    await p.ev('(async()=>{await wl.step(1);wl.frame(0.5)})()');
  },{chunks,releasePage});
}
