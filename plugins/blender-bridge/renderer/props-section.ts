// i18n: catalog
/**
 * The properties in the Blender panel: the scene's bool, int, float
 * and enum properties, the project file's first with their labels, the rest
 * under *Other*. A change goes to Blender at once and the picture follows.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { PropRow } from '../shared/props-view';
import { el, messageOf } from './dom';
import type { Translate } from './i18n';
import type { BridgeState } from './state';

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

/** Fills `section` with the properties as `state` knows them now; empty before Blender has answered. */
export function drawProps(api: DreyPluginApi, t: Translate, state: BridgeState, section: HTMLElement): void {
  const commit: Commit = (row, value) => {
    void state
      .setProp(row.name, value)
      .then(() => state.look().catch(() => undefined))
      .catch((error: unknown) => {
        api.ui.toast({ text: t('blender_bridge.props.failed', { name: row.label, message: messageOf(error) }), kind: 'error' });
        drawProps(api, t, state, section);
      });
  };
  section.replaceChildren();
  if (!state.connected || state.props === null) {
    return;
  }
  const { rows } = state.props;
  const project = rows.filter((row) => row.group === 'project');
  const other = rows.filter((row) => row.group === 'other');
  section.append(el('div', 'bb-group', t('blender_bridge.panel.props')), ...project.map((row) => rowView(row, commit)));
  if (other.length > 0) {
    section.append(el('div', 'bb-group', t('blender_bridge.props.other')), ...other.map((row) => rowView(row, commit)));
  }
  if (rows.length === 0) {
    section.append(api.ui.state({ kind: 'empty', text: t('blender_bridge.props.empty') }));
  }
}
