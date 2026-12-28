import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {flatEye} from '../src/compile.mjs';

export function target(args){
  const explicitCoverage=args.includes('--explicit'),flat=args.includes('--flat');
  assert.ok(!(flat&&explicitCoverage));
  const folder=join(ROOT,flat?'evidence/msaa/flat':explicitCoverage?'evidence/msaa':'evidence/pick');
  const still=join(folder,flat||explicitCoverage?'still.json':'courtyard.json');
  return {explicitCoverage,flat,folder,still,compileOpts:{portable:true,[flatEye]:flat},
    args:args.filter(s=>s!=='--flat'&&s!=='--explicit')};
}
