import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';

/** How the file of a planned change is named: `saving-again.change.md`. */
const CHANGE_FILE = /\.change\.md$/i;

/** Shows a change and answers null, or a sentence that says why not. */
type Show = (payload: { readonly text: string; readonly vaultId: string; readonly path: string }) => Promise<string | null>;

/** The owner's own way to a planned change: a row in the menu of its file in Files, and in the `⋯` menu above its text. */
export function offerChangeFiles(api: DreyPluginApi, show: Show): void {
  const { t } = api.i18n;
  const label = t('architecture.file.show');
  const open = async (path: string, vaultId: string): Promise<void> => {
    let why: string | null;
    try {
      // The text of an open tab counts as it stands there, also when it is not saved yet.
      const text = api.documents.get(path, { vaultId })?.buffer ?? (await api.vault.readFile(path, { vaultId })).content;
      why = await show({ text, vaultId, path });
    } catch (error) {
      console.error('[architecture]', error);
      why = t('architecture.take.failed');
    }
    if (why !== null) {
      await api.ui.showMessage(why, path.slice(path.lastIndexOf('/') + 1));
    }
  };
  api.files.registerContextMenuItems(({ type, path, vaultId }) =>
    type === 'file' && CHANGE_FILE.test(path) ? [{ label, run: () => open(path, vaultId) }] : [],
  );
  api.editor.registerContextMenuItems((target) => {
    const doc = target.surface === 'editor' && target.docPath !== null ? api.documents.get(target.docPath) : null;
    if (doc === null || doc.vaultId === null || !CHANGE_FILE.test(doc.path)) {
      return [];
    }
    const { path, vaultId } = doc;
    return [{ label, icon: 'shapes', group: 'document', run: () => void open(path, vaultId) }];
  });
}
