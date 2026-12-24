/**
 * The shared states of a surface (req-413, board *Polish* 2): empty, loading and
 * failed, each one quiet and with at most one way forward. Plain DOM so the
 * Angular `<app-state>` and `api.ui.state` for plugins draw the same element;
 * the words arrive already translated.
 *
 * - empty: one upright line and, where there is one, the action
 * - loading: three quiet line placeholders, no text on screen; drawn only when the load takes
 *   longer than {@link LOADING_DELAY_MS} (req-451) -- until then the element holds its room, unseen,
 *   so a fast load never flashes and nothing jumps
 * - failed: one plain sentence and *Retry* — no red box, only the glyph is tinted
 */
import type { StateActionSpec, StateSpec } from '../../../shared/plugin-api/renderer';

export type { StateActionSpec, StateSpec };
export type StateKind = StateSpec['kind'];

type IconFactory = (name: string) => SVGElement;

/** How long a load may take before its placeholder shows. */
export const LOADING_DELAY_MS = 400;

const SKELETON_WIDTHS = ['72%', '54%', '64%'] as const;

export function createStateElement(spec: StateSpec, icon: IconFactory): HTMLElement {
  const root = document.createElement('div');
  root.className = `state state-${spec.kind}`;
  if (spec.kind === 'loading') {
    root.setAttribute('role', 'status');
    root.setAttribute('aria-busy', 'true');
    root.classList.add('is-pending');
    setTimeout(() => root.classList.remove('is-pending'), LOADING_DELAY_MS);
    if (spec.text !== undefined) {
      root.setAttribute('aria-label', spec.text);
    }
    for (const width of SKELETON_WIDTHS) {
      const bar = document.createElement('span');
      bar.className = 'state-skeleton';
      bar.style.width = width;
      root.append(bar);
    }
    return root;
  }
  root.setAttribute('role', spec.kind === 'failed' ? 'alert' : 'status');
  if (spec.text !== undefined) {
    const line = document.createElement('p');
    line.className = 'state-line';
    if (spec.kind === 'failed') {
      line.append(icon('circle-alert'));
    }
    line.append(document.createTextNode(spec.text));
    root.append(line);
  }
  if (spec.action !== undefined) {
    root.append(stateButton(spec.action, spec.kind === 'failed', icon));
  }
  return root;
}

function stateButton(action: StateActionSpec, plain: boolean, icon: IconFactory): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = plain ? 'btn' : 'btn quiet';
  if (action.icon !== undefined) {
    button.append(icon(action.icon));
  }
  button.append(document.createTextNode(action.label));
  button.addEventListener('click', () => action.run());
  return button;
}
