// Public accounting checks. No private trial inputs, submissions or tokenizer needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const url = new URL('../../../../evidence/optimization-24h/revision/usage/measures.json', import.meta.url);
const data = JSON.parse(readFileSync(url, 'utf8'));
assert.deepEqual(Object.keys(data).sort(), ['rows', 'total']);
const { rows, total } = data;
const arms = ['W0', 'W1', 'T'];
const ids = Array.from({ length: 10 }, (_, i) => String(7 + i).padStart(2, '0'));
const operations = ['list', 'source.find', 'source.read', 'doc.find', 'doc.read', 'edit', 'check', 'submit', 'context', 'impact'];
const sum = xs => xs.reduce((a, b) => a + b, 0);
const replies = (x, kind) => (x[kind + '.find.replies'] ?? 0) + (x[kind + '.read.replies'] ?? 0);
const keys = new Set([
  'visible', 'initial', 'added', 'hunks', 'firstEditedAt', 'contextOffered', 'unsuccessful',
  'originalRows', 'originalRaw', 'unseenRows', 'unseenRaw', 'anchors', 'whitespacePairs',
  'skipWhitespaceJSON', 'anchorTokens', 'replacementTokens', 'anchorChars', 'copiedBoundaryChars',
  'anchorLineNotInReads', 'fullFileEdits',
]);
for (const op of operations) {
  for (const metric of ['calls', 'requests', 'replies']) keys.add(op + '.' + metric);
}
const transitions = ['readToread', 'readTofind', 'findToread', 'findTofind'];
for (const kind of ['source', 'doc']) {
  for (const metric of [
    'find.payloadHits', 'read.payloadHits', 'repeat', 'repeatLines', 'lines', 'raw', 'afterEdit',
    'deltaJSON32', 'deltaJSON64', 'deltaJSON96', 'emptyQueries', 'omittedHits',
    'longRows', 'longCost', 'longHead', 'longTail', 'snippetDelta', ...transitions,
  ]) keys.add(kind + '.' + metric);
}

const expected = arms.flatMap(arm => ids.map(id => id + '-' + arm));
assert.deepEqual(rows.map(x => x.id + '-' + x.arm).sort(), expected.sort());
const totals = Object.fromEntries(arms.map(a => [a, {}]));
const discovery = {}, visibleBreakdown = {};
for (const x of rows) {
  const { arm, id, actions } = x;
  assert(arms.includes(arm) && ids.includes(id));
  assert(Array.isArray(actions) && actions.every(op => operations.includes(op)));
  assert.equal(actions[0], 'list');
  assert.equal(actions.at(-1), 'submit');
  assert(actions.includes('edit'));
  assert.equal(x.firstEditedAt, 1 + actions.indexOf('edit'));
  assert.equal(x.contextOffered, Number(arm === 'W1'));
  const t = totals[arm];
  for (const [k, v] of Object.entries(x)) {
    if (['arm', 'id', 'actions'].includes(k)) continue;
    assert(keys.has(k) && Number.isSafeInteger(v));
    if (!/deltaJSON|snippetDelta|skipWhitespaceJSON/.test(k)) assert(v >= 0);
    t[k] = (t[k] ?? 0) + v;
  }
  let traffic = x.initial;
  for (const op of operations) {
    const count = actions.filter(a => a === op).length;
    assert.equal(x[op + '.calls'] ?? 0, count);
    for (const suffix of ['requests', 'replies']) {
      const cost = x[op + '.' + suffix] ?? 0;
      assert(count ? cost > 0 : cost === 0);
      traffic += cost;
    }
  }
  assert.equal(traffic, x.visible);
  for (const kind of ['source', 'doc']) {
    const get = key => x[kind + '.' + key] ?? 0;
    assert.equal(get('lines'), get('find.payloadHits') + get('read.payloadHits'));
    assert.equal(get('repeat'), sum(transitions.map(get)));
    assert(get('repeat') <= get('raw') && get('repeatLines') <= get('lines'));
    assert(get('longCost') <= get('raw') && get('longRows') <= get('find.payloadHits'));
  }
  // In this cohort no source lines were read after the first successful edit.
  assert.equal(x['source.afterEdit'] ?? 0, 0);
  assert.equal(x['source.raw'] - (x['source.repeat'] ?? 0), x.originalRaw - (x.unseenRaw ?? 0));
  assert.equal(x['source.lines'] - (x['source.repeatLines'] ?? 0), x.originalRows - (x.unseenRows ?? 0));
  assert(x.copiedBoundaryChars <= x.anchorChars);
}
assert.deepEqual(totals, total);

for (const arm of arms) {
  const group = rows.filter(x => x.arm === arm);
  const t = totals[arm];
  const source = replies(t, 'source'), doc = replies(t, 'doc'), edit = t['edit.requests'];
  visibleBreakdown[arm] = {
    visible: t.visible, initial: t.initial, source, doc, edit,
    other: t.visible - t.initial - source - doc - edit,
  };
  const count = test => group.filter(x => test(x.actions)).length;
  discovery[arm] = {
    sessions: group.length,
    contextOffered: totals[arm].contextOffered,
    firstFind: count(a => a[1] === 'source.find'),
    firstRead: count(a => a[1] === 'source.read'),
    docFind: count(a => a.includes('doc.find')),
    docRead: count(a => a.includes('doc.read')),
    contextOrImpact: count(a => a.includes('context') || a.includes('impact')),
  };
  assert.equal(discovery[arm].contextOrImpact, 0);
  assert.equal(discovery[arm].firstFind + discovery[arm].firstRead, group.length);
}
const gap = totals.W1.visible - totals.T.visible;
const docGap = replies(totals.W1, 'doc') - replies(totals.T, 'doc');
const sourceGap = replies(totals.W1, 'source') - replies(totals.T, 'source');
console.log(JSON.stringify({
  totals, discovery, visibleBreakdown,
  W1minusT: { gap, docGap, sourceGap, other: gap - docGap - sourceGap },
  hypothetical64FractionW1: totals.W1['doc.deltaJSON64'] / totals.W1.visible,
}, null, 2));
