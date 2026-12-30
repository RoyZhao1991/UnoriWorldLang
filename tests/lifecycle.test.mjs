import {execFileSync} from 'node:child_process';
import test from 'node:test';
import {ROOT} from './util.mjs';
for(const file of ['clock','pending']){
  test('page visibility and '+file+' ownership in the bundled host',()=>{
    const env={...process.env};
    delete env.NODE_TEST_CONTEXT;
    execFileSync(process.execPath,['--experimental-vm-modules','--unhandled-rejections=strict',
      'tests/optimization-24h/lifecycle/'+file+'.mjs'],{cwd:ROOT,env,stdio:['ignore','inherit','inherit']});
  });
}
