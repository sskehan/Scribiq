// Where the family tree lives in the book folder: family/tree.ged (a copy of your webtrees
// export, never changed) and family/family.json (what you've ticked off, your main person).

import { fsx } from '../fsapi.js';
import { Tree } from './tree.js';

export const TREE_FILE = ['family', 'tree.ged'];
export const STATE_FILE = ['family', 'family.json'];

export async function loadFamily(book) {
  let state = { done: {}, rootId: '', fileName: '', importedAt: '' };
  try { state = { ...state, ...JSON.parse(await fsx.readText(book.p(...STATE_FILE))) }; } catch (e) { /* none yet */ }
  try {
    const bytes = await fsx.readBytes(book.p(...TREE_FILE));
    return { tree: Tree.fromGedcom(bytes, state), state };
  } catch (e) { return { tree: null, state }; }
}

export async function saveFamilyState(book, state) {
  await fsx.makeDir(book.p('family'));
  await fsx.writeText(book.p(...STATE_FILE), JSON.stringify(state, null, 1));
  book.changedSinceBackup = true;
}

// Copy the chosen GEDCOM into the book folder (replacing the previous copy) and read it.
export async function importGedcom(book, path, state) {
  const bytes = await fsx.readBytes(path);
  const tree = Tree.fromGedcom(bytes);
  if (!tree.size) throw new Error('No people were found in that file. Choose the .ged file exported from webtrees.');
  await fsx.makeDir(book.p('family'));
  await fsx.writeBytes(book.p(...TREE_FILE), bytes);
  state.fileName = String(path).split(/[\\/]/).pop();
  state.importedAt = new Date().toISOString();
  if (state.rootId && !tree.person(state.rootId)) state.rootId = '';
  await saveFamilyState(book, state);
  return tree;
}
