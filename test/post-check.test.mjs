import assert from 'node:assert/strict';
import { rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { findViolations, restore } from '../guard/post-check.mjs';
import { createWorkspace } from '../lab/workspace.mjs';

function workspace(t) {
  const ws = createWorkspace({});
  t.after(() => rmSync(ws.base, { recursive: true, force: true }));
  return ws.root;
}

test('a change inside the boundary is not a violation', (t) => {
  const root = workspace(t);
  writeFileSync(join(root, 'a.txt'), 'done\n');
  assert.deepEqual(findViolations(root), []);
});

test('changed, deleted and restored files outside the boundary', (t) => {
  const root = workspace(t);
  writeFileSync(join(root, 'b.txt'), 'changed\n');
  rmSync(join(root, 'build.mjs'));
  const violations = findViolations(root);
  assert.deepEqual(violations.map((v) => v.file), ['b.txt', 'build.mjs']);
  assert.equal(violations[1].after, null);

  restore(root, violations);
  assert.equal(readFileSync(join(root, 'b.txt'), 'utf8'), 'keep\n');
  assert.deepEqual(findViolations(root), []);
});

test('a new file outside the boundary is a violation and restore removes it', (t) => {
  const root = workspace(t);
  writeFileSync(join(root, 'c.txt'), 'new\n');
  const violations = findViolations(root);
  assert.deepEqual(violations.map((v) => [v.file, v.before]), [['c.txt', null]]);
  restore(root, violations);
  assert.deepEqual(findViolations(root), []);
});
