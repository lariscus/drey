/**
 * The service's state in one of these words (req-276): the colour of the dot
 * on Drey's icon in the tray and on the window's taskbar button, and the
 * tray's tooltip. Pure: the facts the tray already reads every tick in,
 * the verdict out.
 *
 * - **stopped** (grey): no service holds the home — no `service.lock`.
 * - **problem** (red): a component reports `failed` or a part did not start, or the lock names a
 *   service whose control port does not answer.
 * - **needs-you** (amber): a part says that something waits for the owner.
 * - **running** (green): everything else, also a component that sleeps,
 *   starts or is switched off; those are the service at rest.
 */
import type { ComponentFacts } from '../../shared/service-window/contract';
import { failedPartsOf } from './snapshot-map';
import type { Translate } from './tray-menu';

export type TrayStatus = 'stopped' | 'problem' | 'needs-you' | 'running';

export type Rgb = readonly [number, number, number];

export interface TrayStatusFacts {
  /** `service.lock` names a service. */
  readonly locked: boolean;
  /** `GET /status`; null when it did not answer. */
  readonly status: Readonly<Record<string, unknown>> | null;
  /** The components in the order they are drawn: a problem names the first that failed. */
  readonly components: readonly Pick<ComponentFacts, 'label' | 'state'>[];
  /** How many things wait for the owner, over all parts. */
  readonly waiting: number;
}

export type TrayProblem = { readonly kind: 'not_answering' } | { readonly kind: 'failed'; readonly component: string } | { readonly kind: 'part'; readonly part: string };

export interface TrayVerdict {
  readonly status: TrayStatus;
  readonly problem: TrayProblem | null;
}

/** Saturated enough to read as a 7 px dot on a light or a dark taskbar. */
export const STATUS_COLOURS: Readonly<Record<TrayStatus, Rgb>> = {
  stopped: [0x8b, 0x90, 0x99],
  problem: [0xe5, 0x48, 0x4d],
  'needs-you': [0xf5, 0xa5, 0x24],
  running: [0x3f, 0xb9, 0x50],
};

export function trayVerdictOf(facts: TrayStatusFacts): TrayVerdict {
  if (facts.status === null) {
    return facts.locked ? { status: 'problem', problem: { kind: 'not_answering' } } : { status: 'stopped', problem: null };
  }
  const failed = facts.components.find(({ state }) => state === 'failed');
  if (failed !== undefined) {
    return { status: 'problem', problem: { kind: 'failed', component: failed.label } };
  }
  const part = failedPartsOf(facts.status)[0];
  if (part !== undefined) {
    return { status: 'problem', problem: { kind: 'part', part: part.name } };
  }
  return { status: facts.waiting > 0 ? 'needs-you' : 'running', problem: null };
}

function detailOf(verdict: TrayVerdict, t: Translate): string | null {
  const problem = verdict.problem;
  switch (problem?.kind) {
    case 'not_answering':
      return t('service_tray.problem.not_answering');
    case 'part':
      return t('service_tray.problem.part', { part: problem.part });
    case 'failed':
      return t('service_tray.problem.failed', { component: problem.component });
    default:
      return null;
  }
}

/** The tooltip: the header, and what is wrong on a second line. */
export function trayTooltip(verdict: TrayVerdict, t: Translate): string {
  const header = t(`service_tray.header.${verdict.status}`);
  const detail = detailOf(verdict, t);
  return detail === null ? header : `${header}\n${detail}`;
}
