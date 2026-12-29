import {readFileSync} from 'node:fs';
import {plate} from './environment-pair.mjs';
// One imported fixture contains a multi-word environment projection and
// an asymmetric, checked pair law. Only the test driver changes over time.
const read=n=>readFileSync(new URL('./cohort-source/'+n+'.wl',import.meta.url),'utf8');
const text=read('main').replace('"medium.wl"','"plate.wl"')
  .replace('  body a,b,c,d,e\n','')
  .replace('input strength:', 'input churn:bool=false\nstate flip:bool=false\ninput strength:')
  .replace('    let bath=', '    flip= !flip\n    let bath=')
  .replace('polarity:polarity','polarity:if churn&&flip {-0.0} else {polarity}')
  .replace('pa,pb,pc,pd,pe,bath,drive)', 'pa,pb,pc,pd,pe,bath,if flip {drive} else {-drive})');
export const guarded={text,law:read('medium')};
export const synthetic=[{label:'parallel',program:plate},{label:'guarded',program:guarded}].map(x=>({
 ...x,n:5,modes:[{churn:false},{churn:true}]}));
