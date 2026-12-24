import type { ServiceMenuEntry, ServicePartLook, ServicePartView } from '../../shared/plugin-api/service-view';
import { i18n } from '../../shared/i18n';
import type { ComponentFacts, ServiceSnapshot } from '../../shared/service-window/contract';
import type { StatusRow } from './snapshot-map';

type Views = Readonly<Record<string, ServicePartView>>;

/** A part's entry of the icon's menu. */
export interface PartMenuEntry {
  readonly part: string;
  readonly entry: ServiceMenuEntry;
}

/** What the parts show, put together. */
export interface ShownParts {
  readonly components: readonly ComponentFacts[];
  readonly blocks: ServiceSnapshot['blocks'];
  readonly sessions: ServiceSnapshot['sessions'];
  readonly menu: readonly PartMenuEntry[];
  /** How many things wait for the owner. */
  readonly waiting: number;
}

/** A component whose part has no view of it: its name, and the buttons of its state. */
function plain({ name, state, detail }: StatusRow): ComponentFacts {
  const word = state === 'failed' ? i18n.t('service_window.component.failed') : state === 'starting' ? i18n.t('service_window.component.starting') : state === 'stopped' ? i18n.t('service_window.component.stopped') : '';
  const up = state === 'running' || state === 'external' || state === 'failed';
  return { id: name, label: name, detail: detail ?? word, state, actions: up ? ['restart', 'stop'] : ['start'], log: false };
}

/** The components in the order their parts draw them, those without a view last. */
function drawn(looks: readonly ServicePartLook[], stateOf: (name: string) => StatusRow | undefined): readonly ComponentFacts[] {
  return looks.flatMap(({ rows }) =>
    Object.entries(rows).flatMap(([id, { label, detail, actions, log }]) => {
      const row = stateOf(id);
      return row === undefined ? [] : [{ id, label, detail, actions, log: log === true, state: row.state }];
    }),
  );
}

/**
 * The views of the parts, as the window and the icon draw them. It keeps the last ones: once the service is gone nobody
 * can be asked what is drawn then, and while it does not say what the parts show, what stands there must not vanish.
 */
export class PartLooks {
  private last: Views = {};

  /** `components` and `views` as the service answered; `components` is null when it does not. */
  shown(components: readonly StatusRow[] | null, views: Views | null): ShownParts {
    if (components !== null && views !== null) {
      this.last = views;
    }
    const now = this.last;
    const looks: readonly (readonly [string, ServicePartLook])[] = Object.entries(now).flatMap(([part, view]) => {
      const look = components === null ? view.gone : view;
      return look === undefined ? [] : [[part, look] as const];
    });
    const rows = drawn(looks.map(([, look]) => look), (name) => (components === null ? { name, state: 'stopped', detail: null } : components.find((one) => one.name === name)));
    return {
      components: [...rows, ...(components ?? []).filter(({ name }) => !rows.some(({ id }) => id === name)).map(plain)],
      blocks: looks.flatMap(([, look]) => look.blocks ?? []),
      sessions: Object.fromEntries(Object.entries(now).flatMap(([part, { sessions }]) => (sessions === undefined ? [] : [[part, { counted: sessions.counted ?? null, note: sessions.note ?? null }] as const]))),
      menu: looks.flatMap(([part, look]) => (look.menu ?? []).map((entry) => ({ part, entry }))),
      waiting: components === null ? 0 : Object.values(now).reduce((sum, { waiting = 0 }) => sum + waiting, 0),
    };
  }
}
