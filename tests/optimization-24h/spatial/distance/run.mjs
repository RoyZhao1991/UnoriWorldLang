import {replay} from '../variant-runner.mjs';
const variant=process.argv.includes('--normal')?'normal':
  process.argv.includes('--both')?'distance':'broad';
replay({
  folder:'distance',candidate:'cardinal-'+variant,base:'d378466',
  modes:['proof','network','bench','ticks'],
  files:['tests/oriented-contact-cases.mjs','tests/oriented-contact.wl'],
  paths:[],patch:new URL(variant+'.patch',import.meta.url)
});
