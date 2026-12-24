/** The Components tab's list (board 8a): one view model per row, in the words of the part it belongs to. */
import type { I18n } from '../../../../../shared/i18n';
import type { ComponentAction, ComponentState, LocalModelFacts, ServiceSnapshot } from '../../../../../shared/service-window/contract';
import { clock, joinParts } from './format';

export type DotKind = 'running' | 'off' | 'failed' | 'warn';
export type RowIcon = 'restart' | 'stop' | 'start';

export interface RowButton {
  readonly action: ComponentAction;
  readonly icon: RowIcon;
  readonly label: string;
}

export interface ComponentRowVm {
  /** Unique in the list. */
  readonly id: string;
  /** The component its buttons act on; null for a row without buttons. */
  readonly component: string | null;
  readonly name: string;
  readonly detail: string;
  readonly dot: DotKind;
  readonly buttons: readonly RowButton[];
}

export function dotOf(state: ComponentState): DotKind {
  if (state === 'running') {
    return 'running';
  }
  if (state === 'failed') {
    return 'failed';
  }
  return state === 'starting' ? 'warn' : 'off';
}

function modelDetail(i18n: I18n, model: LocalModelFacts): string {
  if (model.reachable === null) {
    return '';
  }
  if (model.reachable) {
    return i18n.t('service_window.component.reachable');
  }
  return joinParts([
    i18n.t('service_window.component.not_reachable'),
    model.lastSeen === null ? null : i18n.t('service_window.component.last_seen', { time: clock(model.lastSeen) }),
  ]);
}

/** No component of the service: the endpoint of Drey's own LLM setting. */
function modelRow(i18n: I18n, model: LocalModelFacts): ComponentRowVm {
  const { name, reachable } = model;
  return {
    id: 'model',
    component: null,
    name: name === null ? i18n.t('service_window.component.model') : i18n.t('service_window.component.model_named', { name }),
    detail: modelDetail(i18n, model),
    dot: reachable === true ? 'running' : reachable === false ? 'failed' : 'off',
    buttons: [],
  };
}

export function componentRows(i18n: I18n, snapshot: ServiceSnapshot | null): readonly ComponentRowVm[] {
  if (snapshot === null) {
    return [];
  }
  const failed = snapshot.failedParts.map(({ name, reason }): ComponentRowVm => ({
    id: `part:${name}`,
    component: null,
    name: i18n.t('service_window.component.part', { part: name }),
    detail: reason,
    dot: 'failed',
    buttons: [],
  }));
  const rows = snapshot.components.map(({ id, label, detail, state, actions }): ComponentRowVm => ({
    id: `component:${id}`,
    component: id,
    name: label,
    detail,
    dot: dotOf(state),
    buttons: actions.map((action) => ({ action, icon: action, label: i18n.t(`service_window.action.${action}`, { name: label }) })),
  }));
  return [...failed, ...rows, modelRow(i18n, snapshot.model)];
}
