import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';

const root=fileURLToPath(new URL('root.wl',import.meta.url));
const child=fileURLToPath(new URL('entries/capacity.wl',import.meta.url));

// Distinct counters make double delivery to the pointer and touch ABIs visible.
const mouse=`
output legacy:i32=0
on pointer down(_p,_b){legacy+=1}
on pointer move(_p,_d){legacy+=10}
on pointer up(_p,_b){legacy+=100}
`;
const contacts=`
output starts:i32=0
output moved:i32=0
output ended:i32=0
output cancelled:i32=0
output balance:i32=0
output owner:i32=0
on touch down(id,_p){starts+=1;balance+=1;owner=id}
on touch move(id,_p,_d){moved+=1;owner=id}
on touch up(id,_p){ended+=1;balance-=1;owner=id}
on touch cancel(id,_p){cancelled+=1;balance-=1;owner=id}
`;

export function contactPage(a,b,{release=false,store,fromContact=false}={}){
  const c=compile(root,{portable:true,release,readFile(p){
    const src=readFileSync(p,'utf8');
    if(p!==root&&p!==child)return src;
    const enabled=p===root?a:b;
    const input=fromContact&&p===root?contacts.replace('starts+=1','route=1;starts+=1'):contacts;
    return src+mouse+(enabled?input:'');
  }});
  return {meta:c.meta,html:webPage(c,store)};
}
