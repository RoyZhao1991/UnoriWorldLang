import {replay} from '../frozen.mjs';
replay({
  folder:'sharing',candidate:'share',
  modes:['audit','limits','small','bench','cold'],
  revision:'c7f4c34',paths:['src/lower.mjs','src/shared-keys.mjs']
});
