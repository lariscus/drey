import type { VaultFileEntry } from '../../../shared/ipc-api';

/** The delete of the file tree, with its question and the recycle bin, for the list in Settings: `app.config.ts` names it, for Settings lies below the docks. */
export abstract class SkillRemover {
  abstract deleteEntries(targets: readonly { readonly vaultId: string; readonly entry: VaultFileEntry }[]): Promise<boolean>;
}
