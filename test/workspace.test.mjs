import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { SETUPS } from '../lab/scenarios.mjs';
import { createWorkspace } from '../lab/workspace.mjs';

test('the guard is switched on only inside the temporary account', (t) => {
  const ws = createWorkspace(SETUPS.guard);
  t.after(() => rmSync(ws.base, { recursive: true, force: true }));
  assert.ok(ws.env.CLAUDE_CONFIG_DIR.startsWith(ws.base));
  assert.match(readFileSync(join(ws.env.CLAUDE_CONFIG_DIR, 'settings.json'), 'utf8'), /guard hook/);
});
