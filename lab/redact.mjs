import { homedir } from 'node:os';

/** The ways a Windows folder can be written: C:\x, C:/x, C:\\x and, in Git Bash, /c/x. Elsewhere there is one. */
function spellings(folder) {
  const slashes = folder.replaceAll('\\', '/');
  const drive = slashes.match(/^([A-Za-z]):(\/.*)$/);
  // Node.js prints some paths with every backslash doubled.
  const doubled = folder.replaceAll('\\', String.raw`\\`);
  return [doubled, folder, slashes, ...(drive ? [`/${drive[1].toLowerCase()}${drive[2]}`] : [])];
}

/** Replace local folders in every string of a value, because they can hold the user's name. */
export function redactFolders(value, workspace, home = homedir()) {
  const names = [...spellings(workspace).map((s) => [s, '<workspace>']), ...spellings(home).map((s) => [s, '<home>'])];
  const clean = (item) => {
    if (typeof item === 'string') {
      return names.reduce((text, [folder, name]) => text.replace(new RegExp(escape(folder), 'gi'), () => name), item);
    }
    if (Array.isArray(item)) return item.map(clean);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, v]) => [key, clean(v)]));
    return item;
  };
  return clean(value);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
