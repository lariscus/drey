import type { SessionBackup, SessionBackupMeta } from '../../../shared/ipc-api';
import type { OpenDoc } from '../services/open-doc';

/** What is noted beside the unsaved text of a tab: the state of the file it was typed over, and where that file is. */
export function keptMeta(doc: OpenDoc): SessionBackupMeta {
  return {
    ...(doc.existsOnDisk || doc.external === true ? { base: { modifiedMs: doc.modifiedMs, content: doc.savedContent } } : {}),
    ...(doc.external === true ? { external: doc.path } : {}),
  };
}

/** Unsaved text as it goes back into its tab; `standing`: the older state of the file the tab has to stand on. */
export interface KeptText {
  readonly text: string;
  readonly standing?: Pick<OpenDoc, 'savedContent' | 'modifiedMs' | 'diskChanged'>;
}

/**
 * How the kept text goes over the file as it was just read into `doc`. A file that changed while Drey was closed is a
 * conflict: the tab stands on the state the text was typed over, so its save asks. Null when nothing was typed over
 * that state: the tab shows the file. A copy of an older Drey does not know its state; there a file newer than the
 * copy asks.
 */
export function keptOver(doc: Pick<OpenDoc, 'savedContent' | 'modifiedMs'>, kept: SessionBackup): KeptText | null {
  const text = kept.content.replace(/\r\n/g, '\n');
  const { base } = kept;
  if (text === doc.savedContent || (base !== undefined && base.content === doc.savedContent)) {
    return { text };
  }
  if (base === undefined) {
    // Nothing is known of that state; `savedContent` only has to differ from the text, or the tab would count as saved.
    return doc.modifiedMs > kept.savedMs ? { text, standing: { savedContent: text === '' ? '\n' : '', modifiedMs: 0, diskChanged: true } } : { text };
  }
  if (text === base.content) {
    return null;
  }
  // Time 0 never matches the file: a program can change a file and put its old time back.
  return { text, standing: { savedContent: base.content, modifiedMs: base.modifiedMs === doc.modifiedMs ? 0 : base.modifiedMs, diskChanged: true } };
}
