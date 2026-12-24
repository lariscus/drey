import { holdsUnsavedText, type OpenDoc } from '../../services/open-doc';

/** A file or folder as a vault names it. */
export interface CopyEnd {
  readonly vaultId: string;
  readonly path: string;
}

/**
 * Main copies what is on disk. The notes under `from` whose tabs hold unsaved text give their copies that text;
 * the originals stay as they are.
 */
export async function writeUnsavedInto(docs: readonly OpenDoc[], from: CopyEnd, to: CopyEnd): Promise<void> {
  for (const doc of docs.filter(holdsUnsavedText)) {
    await window.dreyApi?.saveNote({
      path: `${to.path}${doc.path.slice(from.path.length)}`,
      vaultId: to.vaultId,
      body: doc.bufferContent,
      eol: doc.eol,
      runOnSaveActions: false,
    });
  }
}
