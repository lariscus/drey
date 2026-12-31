import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import {
  extensionOf,
  externalFileKind,
  stagedAsset,
  stagedAttachmentsDir,
  uniqueStagedName,
} from '../shared/stage.js';
import type { AssistantState } from './state.js';

/**
 * External-file paste/drop staging. Files dropped or pasted onto the
 * composer — vault files OR files from anywhere — are staged into the
 * vault (attachments/ beside the reference note) and land as
 * chips: images hash-named via saveAsset, text files, PDFs, Word and Excel files name-preserving and
 * uniqued, everything else skipped.
 *
 * It takes the files themselves (the base composer's `stage`, SDK 1.172), each routed on its own.
 */
export function createFileStager(api: DreyPluginApi, state: AssistantState): (files: readonly File[]) => void {
  const stageExternalFile = async (file: File): Promise<boolean> => {
    const kind = externalFileKind(file.name);
    if (kind === null) {
      return false;
    }
    try {
      const reference = state.parts.notePath() ?? state.activeChatPath() ?? 'chats/scratch.md';
      if (kind === 'image') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        state.parts.addImage(stagedAsset(reference, await api.vault.saveAsset(bytes, extensionOf(file.name), reference)));
        return true;
      }
      const dir = stagedAttachmentsDir(reference);
      const siblings = (await api.vault.listFiles())
        .filter((entry) => entry.type === 'file' && entry.relativePath.startsWith(`${dir}/`))
        .map((entry) => entry.relativePath.slice(dir.length + 1));
      const target = `${dir}/${uniqueStagedName(file.name, siblings)}`;
      if (kind === 'bytes') {
        await api.vault.writeBinary(target, new Uint8Array(await file.arrayBuffer()), { announce: true });
      } else {
        await api.vault.writeFile(target, await file.text());
      }
      state.parts.addFile(target);
      return true;
    } catch {
      return false;
    }
  };

  return (files) => {
    for (const file of files) {
      void stageExternalFile(file);
    }
  };
}
