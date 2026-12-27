// Separate six-order comparison of the experimental compiler. Reuse the
// original timing driver, changing only which WL page fills that slot.
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {sha} from './engine-queue.mjs';

const driver=new URL('./dynamic-tint-capture.mjs',import.meta.url);
const code=readFileSync(driver,'utf8')
  .replace("'smoke','verify','series','paired'","'candidate'")
  .replace("mode==='series'?order.flat()", "mode==='candidate'?order.flat().map(k=>k==='world'?'columns':k)")
  .replace("const builds={meta,", "const builds={contest:'"+sha(readFileSync(new URL(import.meta.url)))+"',meta,");
const hook=registerHooks({load(url,ctx,next){
  return url===driver.href?{format:'module',source:code,shortCircuit:true}:next(url,ctx);
}});
try{await import(driver.href);}finally{hook.deregister();}
