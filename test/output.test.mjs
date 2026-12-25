import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resultsFolder } from '../lab/output.mjs';

test('records are only written inside the results folder', () => {
  assert.match(resultsFolder('results/live'), /results.live$/);
  for (const out of ['..', 'results/../lab', '/tmp/x', 'results-old']) {
    assert.throws(() => resultsFolder(out), /--out must name/);
  }
});
