import test from 'node:test';
test('actual Chrome tab transitions preserve playback intent and held input',async()=>{
  await import('./optimization-24h/lifecycle/tabs.mjs');
});
