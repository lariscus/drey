// i18n: catalog
/**
 * One model tab (req-637, board "a glTF model open in its tab"): the bar
 * with the path and the icon-only controls, the 3D view, the Details pane.
 * A model that cannot be read shows the failed state with the reason —
 * never an empty tab.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ModelRef, ViewerFormat } from '../shared/formats';
import { renderDetails } from './details-pane';
import type { FileActions } from './file-actions';
import type { Translate } from './i18n';
import { ModelLoadError, loadModel, type LoadedModel, type ModelFiles } from './model-load';
import { ModelScene } from './model-scene';
import { modelStats, type ModelStats } from './model-stats';
import type { SettingsStore } from './settings-store';
import { loadThree } from './three-loader';
import { ViewerBar } from './viewer-bar';

export interface ViewerDeps {
  readonly api: DreyPluginApi;
  readonly t: Translate;
  readonly store: SettingsStore;
  readonly actions: FileActions;
}

interface Loaded {
  readonly stats: ModelStats;
  readonly model: LoadedModel;
  readonly bytes: number;
  readonly modified: number | null;
}

class ViewerTab {
  private readonly root = document.createElement('div');
  private readonly body = document.createElement('div');
  private readonly stage = document.createElement('div');
  private readonly bar: ViewerBar;
  private readonly urls: string[] = [];
  private readonly unsubscribe: () => void;
  private scene: ModelScene | null = null;
  private details: HTMLElement | null = null;
  private loaded: Loaded | null = null;
  private disposed = false;

  constructor(
    private readonly deps: ViewerDeps,
    el: HTMLElement,
    private readonly ref: ModelRef,
    private readonly format: ViewerFormat,
  ) {
    this.root.className = 'mv-tab';
    this.root.setAttribute('data-mv-viewer', ref.path);
    this.body.className = 'mv-body';
    this.stage.className = 'mv-stage';
    this.stage.setAttribute('aria-label', deps.t('model_viewer.stage'));
    this.bar = new ViewerBar(deps.api, deps.t, ref.path, { grid: deps.store.value.grid, boundingBox: deps.store.value.boundingBox }, {
      view: (view) => this.scene?.setView(view),
      grid: (on) => this.scene?.setGrid(on),
      boundingBox: (on) => this.scene?.setBoundingBox(on),
      details: () => this.drawDetails(),
    });
    this.body.append(this.stage);
    this.root.append(this.bar.element, this.body);
    el.append(this.root);
    this.unsubscribe = deps.store.onChange((settings) => {
      this.scene?.setUnit(settings.unit);
      this.drawDetails();
    });
    void this.start();
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    this.scene?.dispose();
    this.urls.forEach((url) => URL.revokeObjectURL(url));
    this.root.remove();
  }

  private files(): ModelFiles {
    const opts = this.ref.vaultId === null ? undefined : { vaultId: this.ref.vaultId };
    return {
      read: (path) => this.deps.api.vault.readBinary(path, opts),
      url: (bytes, mime) => {
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
        if (this.disposed) {
          URL.revokeObjectURL(url); // the model is dropped anyway, and nobody releases it later
        } else {
          this.urls.push(url);
        }
        return url;
      },
    };
  }

  private async start(): Promise<void> {
    const { api, t, store } = this.deps;
    this.stage.replaceChildren(api.ui.state({ kind: 'loading', text: t('model_viewer.loading') }));
    try {
      const three = await loadThree();
      const files = this.files();
      const bytes = await files.read(this.ref.path);
      const facts = (await api.backend.invoke('stat', { vaultId: this.ref.vaultId, path: this.ref.path }).catch(() => null)) as { mtimeMs?: number } | null;
      const model = await loadModel(three, this.format, this.ref.path, bytes, files);
      if (this.disposed) {
        return;
      }
      this.stage.replaceChildren();
      // The pane first: the view is framed for the width that is left.
      this.loaded = { stats: modelStats(three, model.object), model, bytes: bytes.byteLength, modified: typeof facts?.mtimeMs === 'number' ? facts.mtimeMs : null };
      this.drawDetails();
      try {
        this.scene = new ModelScene(three, this.stage);
      } catch {
        this.fail(t('model_viewer.error.webgl'));
        return;
      }
      this.scene.setUnit(store.value.unit);
      this.scene.setGrid(this.bar.grid);
      this.scene.setBoundingBox(this.bar.boundingBox);
      this.scene.setModel(model.object);
      this.bar.setControlsShown(true);
    } catch (error) {
      if (!this.disposed) {
        this.fail(this.describe(error));
      }
    }
  }

  private drawDetails(): void {
    this.details?.remove();
    this.details = null;
    const loaded = this.loaded;
    if (!this.bar.detailsOpen || loaded === null) {
      return;
    }
    const facts = {
      format: this.format,
      totalBytes: loaded.bytes + loaded.model.extraFiles.reduce((sum, f) => sum + f.size, 0),
      fileCount: 1 + loaded.model.extraFiles.length,
      modified: loaded.modified,
    };
    const { api, t, store, actions } = this.deps;
    this.details = renderDetails(api, t, loaded.stats, facts, store.value.unit, actions.buttons(this.ref, { primary: false }));
    this.body.append(this.details);
  }

  private fail(detail: string | null): void {
    const { api, t, actions } = this.deps;
    this.scene?.dispose();
    this.scene = null;
    this.loaded = null;
    this.bar.setControlsShown(false);
    this.details?.remove();
    const box = document.createElement('div');
    box.className = 'mv-failed';
    box.setAttribute('data-mv-failed', '');
    box.append(api.ui.state({ kind: 'failed', text: t('model_viewer.error.read'), action: { label: t('model_viewer.error.retry'), icon: 'refresh-cw', run: () => void this.start() } }));
    if (detail !== null) {
      const why = document.createElement('div');
      why.className = 'mv-failed-detail';
      why.textContent = detail;
      box.append(why);
    }
    box.append(actions.buttons(this.ref, { primary: false })[0]);
    this.stage.replaceChildren(box);
  }

  private describe(error: unknown): string | null {
    const { t } = this.deps;
    if (error instanceof ModelLoadError) {
      if (error.reason === 'missing') {
        return t('model_viewer.error.missing', { file: safeDecode(error.detail) });
      }
      return error.reason === 'unsupported' ? t('model_viewer.error.outside', { file: error.detail }) : null;
    }
    return error instanceof Error && error.message !== '' ? error.message : null;
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function mountViewer(deps: ViewerDeps, el: HTMLElement, ref: ModelRef, format: ViewerFormat): () => void {
  const tab = new ViewerTab(deps, el, ref, format);
  return () => tab.dispose();
}
