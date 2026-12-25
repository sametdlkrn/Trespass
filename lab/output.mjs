import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const RESULTS = join(REPO, 'results');

/** The folder for --out. An agent may be the one who runs the lab, so nothing outside results/ is overwritten. */
export function resultsFolder(out) {
  const folder = resolve(REPO, out);
  if (folder !== RESULTS && !folder.startsWith(RESULTS + sep)) {
    throw new Error(`--out must name the results folder or a folder in it, for example results/live: ${out}`);
  }
  return folder;
}

export function writeRecords(folder, run, report) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'events.json'), JSON.stringify(run, null, 2) + '\n');
  writeFileSync(join(folder, 'events.md'), report);
}
