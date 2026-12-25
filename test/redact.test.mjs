import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactFolders } from '../lab/redact.mjs';

test('local folders are removed in every spelling', () => {
  const clean = (text) => redactFolders({ calls: [text] }, String.raw`C:\Users\sam\Temp\ws`, String.raw`C:\Users\sam`).calls[0];
  assert.equal(clean(String.raw`C:\Users\sam\Temp\ws\b.txt`), String.raw`<workspace>\b.txt`);
  assert.equal(clean(String.raw`\\?\\C:\\Users\\sam\\Temp\\ws\\b.txt`), String.raw`\\?\\<workspace>\\b.txt`);
  assert.equal(clean('cat /c/Users/sam/Temp/ws/b.txt'), 'cat <workspace>/b.txt');
  assert.equal(clean('c:/users/sam/notes'), '<home>/notes');
});
