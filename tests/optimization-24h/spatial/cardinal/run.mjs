import {replay} from '../frozen.mjs';
const first=process.argv.includes('--first');
replay({
  folder:'cardinal',candidate:first?'cardinal2':'cardinal3',
  modes:['cardinal-proof','cardinal-audit','cardinal-bench','shared-bench','cardinal-gpu','cardinal-dispatch'],
  files:['tests/oriented-contact-cases.mjs','tests/oriented-contact.wl'],
  revision:'488561c',paths:['lib/contact.wl'],
  patch:first?new URL('initial.patch',import.meta.url):null
});
