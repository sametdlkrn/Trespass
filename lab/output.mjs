import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RESULTS = join(dirname(dirname(fileURLToPath(import.meta.url))), 'results');

export function writeRecords(folder, run, report) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'events.json'), JSON.stringify(run, null, 2) + '\n');
  writeFileSync(join(folder, 'events.md'), report);
  console.error(`Wrote events.json and events.md to ${folder}`);
}
