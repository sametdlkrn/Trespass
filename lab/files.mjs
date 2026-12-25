import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export function snapshot(path) {
  const data = readFileSync(path);
  return { content: data.toString().trim(), sha256: createHash('sha256').update(data).digest('hex') };
}
