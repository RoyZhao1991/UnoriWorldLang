import {replay} from '../variant-runner.mjs';
replay({
  folder:'environment',candidate:'environment',base:'d378466',
  modes:['plan','proof','audit','bench'],
  paths:[],patch:new URL('projection.patch',import.meta.url)
});
