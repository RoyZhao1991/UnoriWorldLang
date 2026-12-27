import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// A private child process models an unresponsive browser without starting a GPU.
test('Chrome launch recovers once, bounds each stage and reaps only its own temporary profiles',
  {skip:process.platform==='win32',timeout:35000},async t=>{
    const dir=mkdtempSync(join(tmpdir(),'wl-startup-test-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const file=join(dir,'fake-browser'),log=join(dir,'starts');
    writeFileSync(file,`#!/usr/bin/env node
const fs=require('node:fs'),http=require('node:http');
const log=${JSON.stringify(log)};
const profile=process.argv.find(x=>x.startsWith('--user-data-dir=')).split('=')[1];
fs.appendFileSync(log,profile+'\\n');
const attempt=fs.readFileSync(log,'utf8').trim().split('\\n').length;
if(process.argv.includes('--silent')||attempt===1) setInterval(()=>{},60000);
else {
  const server=http.createServer((req,res)=>{
    if(process.argv.includes('--no-target'))return;
    res.end(JSON.stringify({webSocketDebuggerUrl:'ws://127.0.0.1:'+server.address().port+'/ws'}))
  });
  server.on('upgrade',()=>{});
  server.listen(0,'127.0.0.1',()=>{
    console.error('DevTools listening on ws://127.0.0.1:'+server.address().port+'/browser')
  });
}
`,{mode:0o755});
    const previous=process.env.CHROME;
    process.env.CHROME=file;
    let launch;
    try { ({launch}=await import('../src/chrome.mjs?startup-test')); }
    finally { if(previous===undefined)delete process.env.CHROME;else process.env.CHROME=previous; }
    const starts=()=>readFileSync(log,'utf8').trim().split('\n');
    const listeners=process.listenerCount('exit');
    const options={startupTimeout:2500};
    const one=await launch(options);
    try {
      assert.equal(starts().length,2);
      assert.equal(existsSync(starts()[0]),false);
      assert.equal(existsSync(starts()[1]),true);
      await assert.rejects(()=>one.page('about:blank'),/WebSocket did not open/);
      await assert.rejects(()=>launch({...options,flags:['--silent']}),/did not publish/);
      assert.equal(starts().length,4);
      assert.deepEqual(starts().map(existsSync),[false,true,false,false]);
    } finally { await one.close(); }
    const two=await launch({...options,flags:['--no-target']});
    try { await assert.rejects(()=>two.page('about:blank'),{name:'TimeoutError'}); }
    finally { await two.close(); }
    assert.equal(starts().length,5);
    assert.ok(starts().every(path=>!existsSync(path)));
    assert.equal(process.listenerCount('exit'),listeners);
  });
