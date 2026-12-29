import {checkOnly as original} from '../../../../src/compile.mjs';
import {checkOnly as current} from '../../../../../share/src/compile.mjs';
import {remote,limit} from './law.mjs';
console.log(JSON.stringify({utc:new Date(),remote:remote(),limit:limit([original,current])}));
