// i18n: catalog
/**
 * The info card for a binary file Drey cannot preview (req-637, board
 * "a binary file as info card"): the thumbnail Blender stores in a .blend
 * when there is one, else the format's glyph; name, kind, size and date;
 * the three ways to open it in its own program (ADR-0066).
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { baseName, extensionOf, type ModelRef } from '../shared/formats';
import { formatBytes } from '../shared/units';
import type { FileActions } from './file-actions';
import { glyph } from './glyphs';
import type { StringKey, Translate } from './i18n';

/** Extension → the key segment of its kind (a key segment cannot start with a digit). */
const KNOWN_TYPES: Readonly<Record<string, string>> = { blend: 'blend', dwg: 'dwg', dxf: 'dxf', '3ds': 'three_ds', max: 'max', skp: 'skp' };

interface Thumbnail {
  readonly width: number;
  readonly height: number;
  readonly rgba: string;
}

/** The kind of file in words: `Blender file`, else `.xyz file`. */
export function typeLabel(t: Translate, path: string): string {
  const ext = extensionOf(path);
  const bare = ext.slice(1);
  const known = KNOWN_TYPES[bare];
  return known !== undefined ? t(`model_viewer.info.type.${known}` as StringKey) : t('model_viewer.info.type.other', { ext: ext === '' ? baseName(path) : ext.toUpperCase() });
}

function thumbnailCanvas(thumb: Thumbnail): HTMLCanvasElement | null {
  const bytes = Uint8ClampedArray.from(atob(thumb.rgba), (c) => c.charCodeAt(0));
  if (bytes.length !== thumb.width * thumb.height * 4) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = thumb.width;
  canvas.height = thumb.height;
  canvas.className = 'mv-thumb-image';
  canvas.getContext('2d')?.putImageData(new ImageData(bytes, thumb.width, thumb.height), 0, 0);
  return canvas;
}

export function mountInfoCard(api: DreyPluginApi, t: Translate, actions: FileActions, el: HTMLElement, ref: ModelRef): () => void {
  const root = document.createElement('div');
  root.className = 'mv-tab';
  const bar = document.createElement('div');
  bar.className = 'mv-bar';
  const pathLabel = document.createElement('span');
  pathLabel.className = 'mv-path';
  pathLabel.textContent = ref.path.split('/').join(' / ');
  bar.append(pathLabel);
  const stage = document.createElement('div');
  stage.className = 'mv-stage mv-card-stage';
  root.append(bar, stage);
  el.append(root);

  const card = document.createElement('div');
  card.className = 'mv-card';
  card.setAttribute('data-mv-info', ref.path);
  const preview = document.createElement('div');
  preview.className = 'mv-thumb mv-thumb-glyph';
  preview.append(glyph('cube'));
  const name = document.createElement('div');
  name.className = 'mv-card-name';
  name.textContent = baseName(ref.path);
  const meta = document.createElement('div');
  meta.className = 'mv-card-meta';
  meta.textContent = typeLabel(t, ref.path);
  const buttons = document.createElement('div');
  buttons.className = 'mv-card-actions';
  buttons.append(...actions.buttons(ref, { primary: true }));
  card.append(preview, name, meta, buttons);
  stage.append(card);

  const alive = { value: true };
  void fillMeta(api, t, ref, meta, alive);
  if (extensionOf(ref.path) === '.blend') {
    void fillThumbnail(api, ref, preview, alive);
  }
  return () => {
    alive.value = false;
    root.remove();
  };
}

/** Kind, size and date from the main side; a missing file says so. */
async function fillMeta(api: DreyPluginApi, t: Translate, ref: ModelRef, meta: HTMLElement, alive: { value: boolean }): Promise<void> {
  try {
    const { size, mtimeMs } = (await api.backend.invoke('stat', { vaultId: ref.vaultId, path: ref.path })) as { size: number; mtimeMs: number };
    if (alive.value) {
      meta.textContent = t('model_viewer.info.meta', { type: typeLabel(t, ref.path), size: formatBytes(size), date: api.i18n.formatDateTime(new Date(mtimeMs)) });
    }
  } catch {
    if (alive.value) {
      meta.textContent = t('model_viewer.info.missing', { path: ref.path });
    }
  }
}

/** The thumbnail Blender stored in the file, in place of the glyph; nothing changes without one. */
async function fillThumbnail(api: DreyPluginApi, ref: ModelRef, preview: HTMLElement, alive: { value: boolean }): Promise<void> {
  const thumb = (await api.backend.invoke('blendThumbnail', { vaultId: ref.vaultId, path: ref.path }).catch(() => null)) as Thumbnail | null;
  const canvas = thumb === null || !alive.value ? null : thumbnailCanvas(thumb);
  if (canvas !== null) {
    preview.className = 'mv-thumb';
    preview.replaceChildren(canvas);
  }
}
