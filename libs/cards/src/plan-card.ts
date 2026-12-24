// i18n: catalog
/**
 * req-896: the one plan card, plain DOM. Drey's plugins reach it as
 * `api.ui.createPlanCard`, Mission Control embeds it; the rules are the model's (`shared/cards/plan-card-model.ts`).
 * One card from proposal to done: the head's counts and the order's id, the parts (accepted ones above the proposed
 * ones), *Accept all* at the foot while parts are proposed. A click on a part's title opens its reasoning. Its look
 * is `plan-card.css`, on the app's tokens.
 *
 * Keyboard: every control is a button in Tab order; on a part's title the Up and Down arrows move to the next
 * part's title, Escape closes an open reasoning.
 */
import type { I18n } from '../../../shared/i18n';
import { orderedParts, planCountsOf, planHeadOf, planStageOf, type PlanCardView } from '../../../shared/cards';
import type { PlanCardCallbacks, PlanCardHandle } from '../../../shared/plugin-api/renderer';
import { el, partNode } from './plan-card-part';

/** What the card needs of its host: the catalog, and the host's icons (absent = text glyphs). */
export interface PlanCardDeps {
  readonly t: I18n['t'];
  readonly icon?: (name: string) => Element;
}

let nextId = 0;

export function createPlanCard(view: PlanCardView, deps: PlanCardDeps, callbacks: PlanCardCallbacks = {}): PlanCardHandle {
  const id = `pc-${(nextId += 1)}`;
  const root = el('div', 'pc');
  root.setAttribute('role', 'group');
  let current = view;
  let busy = false;
  const open = new Set<string>();

  const head = (): HTMLElement => {
    const node = el('div', 'pc-head');
    const { key, params } = planHeadOf(current);
    const title = el('span', 'pc-title', deps.t(key, params));
    title.id = `${id}-head`;
    node.append(title);
    const onOpen = callbacks.onOpen;
    if (onOpen === undefined) {
      node.append(el('span', 'pc-id', current.id));
    } else {
      const link = el('button', 'pc-id', current.id);
      link.type = 'button';
      link.title = deps.t('cards.plan.open', { ticket: current.id });
      link.addEventListener('click', () => onOpen(current.id));
      node.append(link);
    }
    return node;
  };

  const onTitleKey = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement;
    if (!(target instanceof HTMLButtonElement) || !target.classList.contains('pc-part-title')) {
      return;
    }
    if (event.key === 'Escape' && target.getAttribute('aria-expanded') === 'true') {
      event.preventDefault();
      target.click();
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) {
      return;
    }
    const titles = [...root.querySelectorAll<HTMLButtonElement>('button.pc-part-title')];
    const next = titles[titles.indexOf(target) + step];
    if (next !== undefined) {
      event.preventDefault();
      next.focus();
    }
  };
  root.addEventListener('keydown', onTitleKey);

  const foot = (): HTMLElement => {
    const node = el('div', 'pc-foot');
    const button = (cls: string, text: string, run: (() => void) | undefined, off: boolean): void => {
      const b = el('button', cls, text);
      b.type = 'button';
      b.disabled = off;
      if (run !== undefined) {
        b.addEventListener('click', run);
      }
      node.append(b);
    };
    if (current.accepting === true) {
      button('pc-accept-all', deps.t('cards.plan.accepting'), undefined, true);
      return node;
    }
    const counts = planCountsOf(current);
    if (counts.accepted === 0 && current.discardable === true && callbacks.onDiscard !== undefined) {
      button('pc-discard', deps.t('cards.plan.discard'), callbacks.onDiscard, busy);
    }
    const label = counts.accepted === 0 ? deps.t('cards.plan.accept_all') : deps.t('cards.plan.accept_rest', { n: counts.proposed });
    button('pc-accept-all', label, callbacks.onAcceptAll, busy);
    return node;
  };

  const draw = (): void => {
    const focused = root.contains(document.activeElement) ? focusKeyOf(document.activeElement) : null;
    const stage = planStageOf(current);
    root.className = `pc is-${stage}`;
    root.setAttribute('aria-labelledby', `${id}-head`);
    if (current.name !== undefined && current.name !== '') {
      root.setAttribute('aria-label', `${current.name} · ${current.id}`);
      root.removeAttribute('aria-labelledby');
    } else {
      root.removeAttribute('aria-label');
    }
    const list = el('div', 'pc-parts');
    list.setAttribute('role', 'list');
    list.setAttribute('aria-labelledby', `${id}-head`);
    const parts = orderedParts(current);
    const keys = new Set(parts.map((part) => part.key));
    for (const key of [...open]) {
      if (!keys.has(key)) {
        open.delete(key);
      }
    }
    parts.forEach((part, at) => {
      if (at > 0 && part.state === 'proposed' && parts[at - 1]!.state !== 'proposed') {
        list.append(el('div', 'pc-sep'));
      }
      const node = partNode({
        t: deps.t,
        ...(deps.icon === undefined ? {} : { icon: deps.icon }),
        part,
        id: `${id}-p${at}`,
        open: open.has(part.key),
        busy: busy || current.accepting === true,
        callbacks,
        toggle: () => {
          if (!open.delete(part.key)) {
            open.add(part.key);
          }
          draw();
        },
      });
      list.append(node);
      const below = callbacks.below?.(part.key) ?? null;
      if (below !== null) {
        list.append(below);
      }
    });
    const nodes: HTMLElement[] = [head(), list];
    if (stage === 'proposed' && (callbacks.onAcceptAll !== undefined || current.accepting === true)) {
      nodes.push(foot());
    }
    root.replaceChildren(...nodes);
    if (focused !== null) {
      root.querySelector<HTMLElement>(focused)?.focus();
    }
  };

  /** A selector for the focused control that survives a redraw: the part's title or the same action. */
  const focusKeyOf = (node: Element | null): string | null => {
    const part = node?.closest<HTMLElement>('.pc-part');
    if (node === null || part === null || part === undefined) {
      return node?.classList.contains('pc-accept-all') === true ? '.pc-accept-all' : null;
    }
    const key = (part.dataset['key'] ?? '').replace(/["\\]/g, '\\$&');
    const cls = ['pc-part-title', 'pc-chip', 'pc-count', 'pc-talk', 'pc-accept', 'pc-remove', 'pc-link'].find((name) => node.classList.contains(name));
    return cls === undefined ? null : `.pc-part[data-key="${key}"] .${cls}`;
  };

  draw();

  return {
    element: root,
    update: (next) => {
      current = next;
      draw();
    },
    setBusy: (value) => {
      busy = value;
      draw();
    },
    toggleReasoning: (key, show) => {
      const on = show ?? !open.has(key);
      if (on) {
        open.add(key);
      } else {
        open.delete(key);
      }
      draw();
    },
    focus: () => {
      root.querySelector<HTMLElement>('button.pc-part-title')?.focus();
    },
    dispose: () => {
      root.remove();
    },
  };
}
