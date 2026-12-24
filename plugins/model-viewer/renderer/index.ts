// i18n: catalog
import type { DreyPluginApi, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { VIEWER_EXTENSIONS, baseName, classify, docKeyFor, parseDocKey, type ModelRef, type ViewerFormat } from '../shared/formats';
import { formatDimensions } from '../shared/units';
import { createFileActions } from './file-actions';
import { makeTranslate, type Translate } from './i18n';
import { mountInfoCard } from './info-card';
import { loadModel } from './model-load';
import { modelStats } from './model-stats';
import { ProgramList } from './program-list';
import { registerSettingsPage } from './settings-page';
import { SettingsStore } from './settings-store';
import { loadThree } from './three-loader';
import { mountViewer } from './viewer-tab';

/**
 * The 3D models plugin (req-637, brief §4): .glb, .gltf, .obj, .stl and
 * .fbx open in a tab with the bundled three.js; binary CAD and Blender
 * files open as an info card with the ways to their own program
 * (ADR-0066). Renderer-only work except what the sandbox cannot do — a
 * file's size and date, opening a program, File Explorer, a .blend's
 * thumbnail — which the plugin's main side does.
 */

const KIND = 'model-viewer';

/** Measures a model without opening a tab: the Files panel's *Show dimensions*. */
async function showDimensions(api: DreyPluginApi, t: Translate, store: SettingsStore, ref: ModelRef, format: ViewerFormat): Promise<void> {
  const name = baseName(ref.path);
  const urls: string[] = [];
  const opts = ref.vaultId === null ? undefined : { vaultId: ref.vaultId };
  try {
    const three = await loadThree();
    const files = {
      read: (path: string) => api.vault.readBinary(path, opts),
      url: (bytes: Uint8Array, mime: string) => {
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
        urls.push(url);
        return url;
      },
    };
    const model = await loadModel(three, format, ref.path, await files.read(ref.path), files);
    const dimensions = formatDimensions(modelStats(three, model.object).size, store.value.unit);
    api.ui.toast({
      text: t('model_viewer.toast.dimensions', { name, dimensions }),
      action: { label: t('model_viewer.toast.copy'), run: () => void navigator.clipboard.writeText(dimensions) },
    });
  } catch {
    api.ui.toast({ text: t('model_viewer.toast.failed', { name }) });
  } finally {
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
}

const plugin: PluginRendererModule = {
  activate(api: DreyPluginApi) {
    const t = makeTranslate(api);
    const store = new SettingsStore(api);
    const programs = new ProgramList(api);
    const actions = createFileActions(api, t, programs);
    const open = (ref: ModelRef): void => api.documents.addDoc(KIND, docKeyFor(ref), baseName(ref.path));

    api.ui.registerDocKind({
      kind: KIND,
      icon: 'layers',
      serialize: () => null,
      restore: (key) => {
        const ref = parseDocKey(key);
        if (ref !== null) {
          open(ref);
        }
      },
      statusText: (key) => parseDocKey(key)?.path ?? null,
      mount: (el, key) => {
        const ref = parseDocKey(key);
        if (ref === null) {
          return () => undefined;
        }
        const kind = classify(ref.path, []);
        return kind?.kind === 'viewer' ? mountViewer({ api, t, store, actions }, el, ref, kind.format) : mountInfoCard(api, t, actions, el, ref);
      },
    });

    // The opener follows the info-card list of Settings: registered again whenever it changes.
    let unregisterOpener: (() => void) | null = null;
    let openerExtensions = '';
    const registerOpener = (): void => {
      const extensions = [...VIEWER_EXTENSIONS, ...store.value.infoExtensions];
      if (extensions.join(' ') === openerExtensions) {
        return;
      }
      openerExtensions = extensions.join(' ');
      unregisterOpener?.();
      unregisterOpener = api.documents.registerFileOpener({ extensions, open: (path, vaultId) => open({ path, vaultId }) });
    };
    registerOpener();
    store.onChange(registerOpener);

    api.files.registerContextMenuItems((target) => {
      const kind = target.type === 'file' ? classify(target.path, []) : null;
      if (kind?.kind !== 'viewer') {
        return [];
      }
      const ref: ModelRef = { vaultId: target.vaultId, path: target.path };
      return [
        { label: t('model_viewer.menu.preview'), run: () => open(ref) },
        { label: t('model_viewer.menu.dimensions'), run: () => showDimensions(api, t, store, ref, kind.format) },
      ];
    });

    registerSettingsPage(api, t, store, programs);
  },
};

export default plugin;
