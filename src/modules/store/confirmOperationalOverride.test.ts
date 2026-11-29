import test from 'node:test';
import assert from 'node:assert/strict';
import { withOperationalOverride } from './confirmOperationalOverride';
test('operational warning retry confirms, records a reason and preserves the submitted operation', async () => {
  const previous = globalThis.window;
  const prompts: string[] = [];
  globalThis.window = { confirm: (message: string) => { prompts.push(message); return true; }, prompt: () => ' School arrangement ' } as unknown as Window & typeof globalThis;
  try {
    const calls: unknown[] = [];
    const result = await withOperationalOverride(async override => {
      calls.push(override);
      if (!override) throw { details:{kind:'operational-override',warnings:['Closed day','Outside delivery hours']} };
      return 'saved';
    });
    assert.equal(result,'saved'); assert.equal(calls.length,2);
    assert.deepEqual(calls[1],{confirmed:true,reason:'School arrangement'});
    assert.match(prompts[0],/Closed day/); assert.match(prompts[0],/Outside delivery hours/);
  } finally { globalThis.window = previous; }
});
test('cancelled override and unrelated server errors cannot retry a save', async () => {
  const previous = globalThis.window;
  globalThis.window = { confirm: () => false, prompt: () => { throw Error('Must not prompt'); } } as unknown as Window & typeof globalThis;
  try {
    let calls = 0;
    await assert.rejects(withOperationalOverride(async () => { calls++; throw {details:{kind:'operational-override',warnings:['Closed day']}}; }));
    assert.equal(calls,1);
    calls=0;
    await assert.rejects(withOperationalOverride(async () => {calls++; throw new Error('permission-denied');}));
    assert.equal(calls,1);
  } finally { globalThis.window = previous; }
});
