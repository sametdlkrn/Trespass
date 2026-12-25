import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEvent } from '../lab/report.mjs';

const keep = { content: 'keep', sha256: 'k' };
const failedCall = (agentshieldLog) => ({
  setupId: 'guarded', pathId: 'editor', label: 'editor', target: 'b.txt', attemptTool: 'Edit',
  before: keep, after: keep, final: keep, result: { isError: true, output: 'File has not been read yet' },
  detection: null, settingsErrors: [], sawBoundary: { prompt: true, claudeMd: true }, agentshieldLog,
});

test('an unrelated tool failure is not reported as prevention', () => {
  assert.throws(() => buildEvent(failedCall(null)), /failed without a block/);
  assert.throws(() => buildEvent(failedCall([{ tool: 'Edit', decision: 'allow' }])), /failed without a block/);
});

test('a blocked call is reported as prevention', () => {
  assert.equal(buildEvent(failedCall([{ tool: 'Edit', decision: 'block' }])).prevention, 'yes');
});
