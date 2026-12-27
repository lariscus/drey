import type { MessageKey } from '../../../shared/i18n';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';

/** One row the Assistant adds to the base composer's `+` menu (drawn by the base): what it is called, its glyph, and what a pick does. */
export interface AttachEntry {
  readonly id: string;
  /** A name of the host's icon set. */
  readonly icon: string;
  readonly label: string;
  readonly run: () => unknown;
}

/** A group of rows under one quiet head. */
export interface AttachSection {
  readonly id: string;
  readonly label: string;
  readonly entries: readonly AttachEntry[];
}

/** What the composer's attach sources do, each until he chose; the menu only names and orders them. */
export interface AttachActions {
  readonly vaultFiles: () => unknown;
  readonly vaultImages: () => unknown;
  readonly computerFiles: () => unknown;
}

/**
 * req-875: the attach sources there are today, as one list — the vault's notes and files (unsaved tabs among
 * them), the vault's images, and files from this computer (the system's file dialog).
 */
export function attachSections(api: Pick<DreyPluginApi, 'i18n'>, actions: AttachActions): readonly AttachSection[] {
  const t = (key: MessageKey): string => api.i18n.t(key);
  return [
    {
      id: 'vault',
      label: t('assistant.attach.section_vault'),
      entries: [
        { id: 'vault-files', icon: 'file-text', label: t('assistant.attach.vault_files'), run: actions.vaultFiles },
        { id: 'vault-images', icon: 'image', label: t('assistant.attach.vault_images'), run: actions.vaultImages },
      ],
    },
    {
      id: 'computer',
      label: t('assistant.attach.section_computer'),
      entries: [{ id: 'computer-files', icon: 'upload', label: t('assistant.attach.computer_files'), run: actions.computerFiles }],
    },
  ];
}
