/**
 * The ring before the model's name: how full the model's window was at the last answer, so that the user sees when a
 * new chat makes sense. It reads what that answer's Details show, and a click opens that part of them.
 */
import type { ConversationThread, ConversationTurnManifest } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { attachDetailsCard } from './details-card';
import { el } from './dom';
import { contextRows, isLive } from './target-usage';
import type { TargetController } from './targets';

const SVG = 'http://www.w3.org/2000/svg';

export interface ContextRing {
  readonly node: HTMLButtonElement;
  /** Reads the conversation on screen again. */
  show(): void;
}

/** What the last finished answer says of its window; null where it says nothing. */
export function contextOf(thread: ConversationThread | null): ConversationTurnManifest | null {
  const last = thread?.messages.filter((message) => message.role === 'agent' && !isLive(message) && message.line === undefined && message.handOver === undefined).at(-1);
  const manifest = last?.usage?.manifest;
  return manifest === undefined || manifest.budgetTokens <= 0 ? null : manifest;
}

function circle(className: string): SVGCircleElement {
  const node = document.createElementNS(SVG, 'circle');
  node.setAttribute('class', className);
  node.setAttribute('cx', '9');
  node.setAttribute('cy', '9');
  node.setAttribute('r', '6.5');
  node.setAttribute('pathLength', '100');
  return node;
}

export function mountContextRing(api: ConversationPanelApi, targets: Pick<TargetController, 'thread'>): ContextRing {
  const button = el('button', 'icon-btn context-ring');
  button.type = 'button';
  button.hidden = true;
  const ring = document.createElementNS(SVG, 'svg');
  ring.setAttribute('viewBox', '0 0 18 18');
  ring.setAttribute('aria-hidden', 'true');
  const used = circle('used');
  ring.append(circle('room'), used);
  button.append(ring);

  const card = el('div', 'usage-record turn-record');
  card.setAttribute('aria-label', api.i18n.t('conversation.usage.context'));
  const areaOf = (): { left: number; top: number; right: number; bottom: number } => {
    const { left, right } = (button.closest('.assistant-composer') ?? document.body).getBoundingClientRect();
    return { left, top: 0, right, bottom: window.innerHeight };
  };
  attachDetailsCard(button, card, { areaOf, hold: (shown) => api.ui.holdOverlay(shown) });

  let drawn: ConversationTurnManifest | null = null;
  const show = (): void => {
    const now = contextOf(targets.thread());
    button.hidden = now === null;
    if (now === null || now === drawn) {
      return;
    }
    drawn = now;
    const share = Math.min(1, now.totalTokens / now.budgetTokens);
    const title = api.i18n.t(now.droppedTurns > 0 ? 'conversation.context.left_out' : 'conversation.context.full', { share, count: now.droppedTurns });
    button.title = title;
    button.setAttribute('aria-label', title);
    button.classList.toggle('left-out', now.droppedTurns > 0);
    used.setAttribute('stroke-dasharray', `${share * 100} 200`);
    card.replaceChildren(...contextRows(api, now));
  };
  return { node: button, show };
}
