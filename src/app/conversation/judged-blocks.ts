import {
  BASE_DOCUMENT_CONTEXT,
  BASE_SELECTION_CONTEXT,
  type AdmittedAttachments,
  type ContextBlock,
  type RefusedAttachment,
  type TurnAttachment,
  type TurnSelectionFile,
} from '../../../shared/conversation';
import { EXTERNAL_KEY_PREFIX } from '../../../shared/external-open';
import { pathOfKey, vaultIdOfKey } from '../services/open-doc';

/**
 * The reference blocks of a target's turn that speak of a file: main judges each before the target's own model hears of
 * it, for a name says something too. The selection and the open document are judged as that file for the target's reader.
 */
export function judgedFileOf(block: ContextBlock): TurnSelectionFile | null {
  const path = block.subject?.path;
  if (typeof path !== 'string' || path === '') {
    return null;
  }
  if (block.source === BASE_DOCUMENT_CONTEXT) {
    return documentFileOf(path);
  }
  if (block.source !== BASE_SELECTION_CONTEXT) {
    return null;
  }
  const vaultId = block.subject?.vaultId;
  return { path, ...(typeof vaultId === 'string' ? { vaultId } : block.subject?.unsaved === true ? { unsaved: true as const } : {}) };
}

/** The open document by its tab key: a file elsewhere by its absolute path, a key without a vault as a tab never saved. */
function documentFileOf(key: string): TurnSelectionFile {
  if (key.startsWith(EXTERNAL_KEY_PREFIX)) {
    return { path: key.slice(EXTERNAL_KEY_PREFIX.length), named: true };
  }
  const vaultId = vaultIdOfKey(key);
  return { path: pathOfKey(key), named: true, ...(vaultId === null ? { unsaved: true as const } : { vaultId }) };
}

type Admit = (attachments: readonly TurnAttachment[]) => Promise<AdmittedAttachments>;

/**
 * The blocks without those main refused, and without a plugin's block about a file of the active vault that a reader
 * without the flag may not read (the chats on a document): it is left out rather than binding the conversation.
 */
export async function admittedBlocks(blocks: readonly ContextBlock[], refused: readonly RefusedAttachment[], admit: Admit): Promise<ContextBlock[]> {
  const held = new Set(refused.map((one) => one.path));
  const kept = await Promise.all(
    blocks.map(async (block) => {
      const file = judgedFileOf(block);
      const path = block.subject?.path;
      if (file !== null || typeof path !== 'string' || path === '') {
        return file === null || !held.has(file.path);
      }
      return (await admit([{ kind: 'file', path }]).catch(() => null))?.admitted.length === 1;
    }),
  );
  return blocks.filter((_block, at) => kept[at]);
}
