// Entry points of the verifier. Nothing in src/ or runtime/ imports this folder: `compile` only calls the `verify` function it is given.
import { validate } from './validate.mjs';
import { checkRules, folderRewrites, LEMMAS, UNSOUND } from './rules.mjs';
import {checkIndexMath} from './index-math.mjs';
validate.indexMath=checkIndexMath;
export { validate };
export async function verifyRules() {
  const f = folderRewrites(), rules = [...f.rules, ...LEMMAS], r = await checkRules([...rules, ...UNSOUND]), sound = r.slice(0, rules.length), wrong = r.slice(rules.length);
  return { ok: !f.wrong.length && sound.every(x => x.proved) && wrong.every(x => !x.proved && x.witness), rewrites: f.rules.length, lemmas: LEMMAS.length, constantFolds: f.constants, wrongFolds: f.wrong, sound, unsound: wrong };
}
// One line per site: what the validator itself established, next to the optimizer's label.
export function siteReport(c) {
  return c.obligations.map(o => { const s = c.proof.sites.get(o.id), found = s.retained ? 'retained' : s.proved ? 'proved' : 'unreachable'; return { ...c.meta.sites[o.id - 1], id: o.id, lib: o.lib, status: o.status, checked: found, copies: s, agrees: found === (o.status === 'eliminated' ? 'proved' : o.status) }; });
}
