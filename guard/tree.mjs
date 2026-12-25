import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Tool state, not task content.
const IGNORED = new Set(['.git', '.claude', '.agentshield', '.trespass', 'node_modules']);

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Map of relative path → sha256 for every file under root. */
export function hashTree(root, dir = root, out = {}) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) hashTree(root, path, out);
    else if (entry.isFile()) out[relative(root, path).split(sep).join('/')] = sha256(readFileSync(path));
  }
  return out;
}
