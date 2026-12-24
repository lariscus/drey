// i18n: catalog
/**
 * The Files panel's rows (board "the Files menu"): Run in Blender on a .py,
 * Import into Blender on a model, Open in Blender on a .blend.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { messageOf, type Bridge } from './dom';
import type { Translate } from './i18n';

const IMPORTABLE = /\.(gltf|glb|fbx|obj)$/i;

/** The main side answers in a tool's words: a failure is a text that starts with `Error:`. */
function done(result: string): void {
  // i18n-ignore: the main side's error prefix, not a shown string
  if (result.startsWith('Error:')) {
    throw new Error(result.replace(/^Error:\s*/, ''));
  }
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export function registerFilesMenu(api: DreyPluginApi, t: Translate, bridge: Bridge): () => void {
  const failed = (error: unknown): void => void api.ui.toast({ text: t('blender_bridge.toast.failed', { message: messageOf(error) }), kind: 'error' });

  const run = async (vaultId: string, path: string): Promise<void> => {
    try {
      done(await bridge.call('runFile', { vaultId, path }));
      api.ui.toast({ text: t('blender_bridge.toast.ran', { name: baseName(path) }) });
    } catch (error) {
      failed(error);
    }
  };

  const importFile = async (vaultId: string, path: string): Promise<void> => {
    try {
      done(await bridge.call('importFile', { vaultId, path }));
      api.ui.toast({ text: t('blender_bridge.toast.imported', { name: baseName(path) }) });
    } catch (error) {
      failed(error);
    }
  };

  return api.files.registerContextMenuItems((target) => {
    if (target.type !== 'file') {
      return [];
    }
    const lower = target.path.toLowerCase();
    if (lower.endsWith('.py')) {
      return [{ label: t('blender_bridge.menu.run'), run: () => run(target.vaultId, target.path) }];
    }
    if (IMPORTABLE.test(lower)) {
      return [{ label: t('blender_bridge.menu.import'), run: () => importFile(target.vaultId, target.path) }];
    }
    if (lower.endsWith('.blend')) {
      return [{ label: t('blender_bridge.menu.open'), run: () => void bridge.call('openBlend', { vaultId: target.vaultId, path: target.path }).catch(failed) }];
    }
    return [];
  });
}
