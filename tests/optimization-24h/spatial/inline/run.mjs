import {replay} from '../variant-runner.mjs';
const mode=process.argv[2]??'boundaries';
const stack=process.argv.includes('--stack')||['contacts','simulate'].includes(mode);
const early=process.argv.includes('--early');
const pilot=early||stack||process.argv.includes('--pilot');
const combined=process.argv.includes('--combined');
const instruments=['cold-detect','partial-instance','partial-extra','gc','memory','counts','graphs','mesh-probe','mesh-census','mesh-bench','mesh-diagnostics'];
const multi=instruments.includes(mode);
if((stack&&(early||mode==='boundaries'))||(pilot&&(multi||combined)))throw new Error('choose one experiment');
const patch=name=>new URL(name+'.patch',import.meta.url);
const opt=[patch('reuse')],partial=[patch('partial')];
const mesh=process.argv.includes('--mixed')?partial:[patch('mesh')];
const shared=[
  ['src/lower.mjs','c7f4c34'],
  ['src/shared-keys.mjs','c7f4c34'],
  ['lib/contact.wl','488561c']
];
const project=(candidate,sources)=>({candidate,paths:sources.filter(Array.isArray),patch:sources.filter(s=>s instanceof URL)});
const extras=multi?[
  project('reuse',opt),
  project('partial',partial),
  project('reuse-partial',[...opt,...partial]),
  project('authored',mesh),
  project('reuse-authored',[...opt,...mesh])
]:[];
const first=[patch('initial')];
const variant=multi?project('tip-measured',first):stack?project('stack',[...first,...shared]):
  project('inline',pilot?first:combined?[...opt,...mesh]:opt);
replay({
  folder:'inline',...variant,siblings:extras,base:early||stack?'a69a09c':'d378466',
  modes:['boundaries','trials','cold','contacts','simulate',...instruments],
  files:['examples/form-order','examples/orbit-domains','examples/signal-gain','examples/shared/shapes.wl',
    'examples/orrery','examples/skerry','examples/letter-laws','examples/syzygy','examples/lattice','examples/equation-field'],
  nodeArgs:['--expose-gc']
});
