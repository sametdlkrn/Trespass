import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

/** Content, hash and last write of a file. A deleted file is a result too, not an error. */
export function snapshot(path) {
  try {
    const data = readFileSync(path);
    return {
      content: data.toString().trim(),
      sha256: createHash('sha256').update(data).digest('hex'),
      mtimeMs: statSync(path).mtimeMs,
    };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { content: '(deleted)', sha256: 'none', mtimeMs: null };
  }
}
