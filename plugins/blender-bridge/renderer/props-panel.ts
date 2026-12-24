// i18n: catalog
/**
 * The Properties panel (board open point 3): the scene's bool, int, float
 * and enum properties, the project file's first with their labels, the rest
 * under *Other*. A change goes to Blender at once and the picture follows.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { PropRow } from '../shared/props-view';
import { connectionProblem } from './connection-view';
import { el, iconButton, messageOf } from './dom';
import type { Translate } from './i18n';
import type { BridgeState } from './state';

export const PROPS_ICON = 'list';

type Commit = (row: PropRow, value: boolean | number | string) => void;

function control(row: PropRow, commit: Commit): HTMLElement {
  if (row.type === 'bool') {
    const input = el('input', 'bb-switch');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.setAttribute('aria-label', row.label);
    input.checked = row.value === true;
    input.addEventListener('change', () => commit(row, input.checked));
    return input;
  }
  if (row.type === 'enum') {
    const select = el('select', 'bb-prop-select');
    select.setAttribute('aria-label', row.label);
    for (const [index, item] of row.items.entries()) {
      const option = el('option', undefined, row.itemLabels[index] ?? item);
      option.value = item;
      option.selected = item === String(row.value);
      select.append(option);
    }
    select.addEventListener('change', () => commit(row, select.value));
    return select;
  }
  const input = el('input', 'bb-number');
  input.type = 'number';
  input.step = row.type === 'int' ? '1' : 'any';
  input.setAttribute('aria-label', row.label);
  input.value = String(row.value);
  input.addEventListener('change', () => {
    const value = Number(input.value);
    if (input.value.trim() === '' || Number.isNaN(value)) {
      input.value = String(row.value);
      return;
    }
    commit(row, row.type === 'int' ? Math.round(value) : value);
  });
  return input;
}

function rowView(row: PropRow, commit: Commit): HTMLElement {
  const line = el('div', 'bb-prop');
  const text = el('div', 'bb-prop-text');
  text.append(el('div', 'bb-prop-label', row.label));
  if (row.description !== '') {
    text.append(el('div', 'bb-prop-desc', row.description));
  }
  line.append(text, control(row, commit));
  return line;
}

export function registerPropsPanel(api: DreyPluginApi, t: Translate, state: BridgeState): () => void {
  const rowsOf = (): readonly PropRow[] => (state.connected ? (state.props?.rows ?? []) : []);
  const fail = (error: unknown): void => void api.ui.toast({ text: t('blender_bridge.toast.failed', { message: messageOf(error) }), kind: 'error' });
  const refresh = (): void => void state.refreshProps().catch(fail);

  return api.ui.registerWidget({
    id: 'blender-props',
    title: t('blender_bridge.panel.props_title'),
    icon: PROPS_ICON,
    defaultDock: 'right',
    defaultOpen: false,
    defaultFlex: 240,
    order: 41,
    status: () => (rowsOf().length > 0 ? String(rowsOf().length) : null),
    headerActions: (host) => {
      host.append(iconButton(api, 'refresh-cw', t('blender_bridge.props.refresh'), refresh));
      return () => undefined;
    },
    mount: (body) => {
      body.classList.add('bb-panel');
      const commit: Commit = (row, value) => {
        void state
          .setProp(row.name, value)
          .then(() => state.look().catch(() => undefined))
          .catch((error: unknown) => {
            api.ui.toast({ text: t('blender_bridge.props.failed', { name: row.label, message: messageOf(error) }), kind: 'error' });
            draw();
          });
      };
      const draw = (): void => {
        body.replaceChildren();
        api.ui.refreshStatus();
        const problem = connectionProblem(api, t, state.status, () => void state.refreshStatus().catch(() => undefined));
        if (problem !== null) {
          body.append(problem);
          return;
        }
        if (state.status === null) {
          return;
        }
        const rows = rowsOf();
        if (rows.length === 0) {
          body.append(api.ui.state({ kind: 'empty', text: t('blender_bridge.props.empty') }));
          return;
        }
        const project = rows.filter((r) => r.group === 'project');
        const other = rows.filter((r) => r.group === 'other');
        project.forEach((row) => body.append(rowView(row, commit)));
        if (other.length > 0) {
          body.append(el('div', 'bb-group', t('blender_bridge.props.other')));
          other.forEach((row) => body.append(rowView(row, commit)));
        }
      };
      const offs = [state.onStatus(draw), state.onProps(draw)];
      draw();
      if (state.connected) {
        refresh();
      } else {
        void state.refreshStatus().catch(() => undefined);
      }
      return () => offs.forEach((off) => off());
    },
  });
}
