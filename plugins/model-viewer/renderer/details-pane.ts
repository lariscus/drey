// i18n: catalog
/**
 * The Details pane at the right of a model tab (req-637, board open point 1):
 * dimensions in the unit from Settings, geometry counts, materials with
 * their base colour, the file, and the ways out of Drey at its foot.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ViewerFormat } from '../shared/formats';
import { formatBytes, formatLength, type LengthUnit } from '../shared/units';
import type { StringKey, Translate } from './i18n';
import type { ModelStats } from './model-stats';

export interface FileFacts {
  readonly format: ViewerFormat;
  /** The model file and every file it references, in bytes. */
  readonly totalBytes: number;
  readonly fileCount: number;
  readonly modified: number | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function head(text: string, count?: number): HTMLElement {
  const h = el('div', 'mv-group', text);
  if (count !== undefined) {
    h.append(el('span', 'mv-group-count', String(count)));
  }
  return h;
}

function pair(label: string, value: string): HTMLElement {
  const row = el('div', 'mv-kv');
  row.append(el('span', 'mv-k', label), el('span', 'mv-v', value));
  return row;
}

export function renderDetails(api: DreyPluginApi, t: Translate, stats: ModelStats, file: FileFacts, unit: LengthUnit, buttons: readonly HTMLElement[]): HTMLElement {
  const pane = el('div', 'mv-details');
  pane.setAttribute('data-mv-details', '');
  const number = (n: number): string => api.i18n.formatNumber(n);
  pane.append(
    head(t('model_viewer.details.dimensions')),
    pair(t('model_viewer.details.width'), formatLength(stats.size.width, unit)),
    pair(t('model_viewer.details.depth'), formatLength(stats.size.depth, unit)),
    pair(t('model_viewer.details.height'), formatLength(stats.size.height, unit)),
    head(t('model_viewer.details.geometry')),
    pair(t('model_viewer.details.polygons'), number(stats.polygons)),
    pair(t('model_viewer.details.vertices'), number(stats.vertices)),
    pair(t('model_viewer.details.meshes'), number(stats.meshes)),
  );
  if (stats.materials.length > 0) {
    pane.append(head(t('model_viewer.details.materials'), stats.materials.length));
    for (const material of stats.materials) {
      const row = el('div', 'mv-material');
      const swatch = el('span', 'mv-swatch');
      if (material.color !== null) {
        swatch.style.background = material.color;
      }
      row.append(swatch, el('span', 'mv-material-name', material.name === '' ? t('model_viewer.details.unnamed') : material.name));
      pane.append(row);
    }
  }
  pane.append(
    head(t('model_viewer.details.file')),
    pair(t('model_viewer.details.format'), t(`model_viewer.format.${file.format}` as StringKey)),
    pair(t('model_viewer.details.size'), formatBytes(file.totalBytes)),
  );
  if (file.fileCount > 1) {
    pane.append(pair(t('model_viewer.details.files'), number(file.fileCount)));
  }
  if (file.modified !== null) {
    pane.append(pair(t('model_viewer.details.modified'), api.i18n.formatDateTime(new Date(file.modified))));
  }
  const foot = el('div', 'mv-details-foot');
  foot.append(...buttons);
  pane.append(foot);
  return pane;
}
