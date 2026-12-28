import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {samples} from '../mesh-relief/samples.mjs';
import {compose} from './coverage.mjs';
const [mode,dir=join(ROOT,'evidence/relief-cold')]=process.argv.slice(2);
for(const w of [1920,3840]){
  const {replay,differences}=await samples(w,mode,dir,'opaque',compose);
  console.log(JSON.stringify({w,replay,differences}));
}
