import type { ProposalsConfig, ShownProposal, ShownQuestion } from './proposal-state';
import { changeIcon, OLD } from './text';

/** Under a proposal: why, and the two buttons. Under a question's passage: a card with its answers. */

/** On an element of a proposal or a question: its ids, for the bar beside it. */
export const PROPOSAL = 'data-proposal';

function button(act: string, label: string, press: () => void, icon: 'check' | 'cross' | null, only = false): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = only ? 'cm-proposal-btn cm-proposal-icon' : 'cm-proposal-btn';
  element.dataset['act'] = act;
  if (icon !== null) {
    element.innerHTML = changeIcon(icon);
  }
  if (only) {
    element.title = label;
    element.setAttribute('aria-label', label);
  } else {
    element.append(label);
  }
  element.addEventListener('click', press);
  return element;
}

/** What is pressed here is no click into the text or the table around it. */
function closed<T extends HTMLElement>(element: T): T {
  element.setAttribute(OLD, '');
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup']) {
    element.addEventListener(type, (event) => {
      event.stopPropagation();
      if (type === 'mousedown' && event.target instanceof Element && event.target.closest('button') !== null) {
        // The caret stays where it is.
        event.preventDefault();
      }
    });
  }
  return element;
}

export function proposalFoot({ id, reason, notice, takes }: ShownProposal, { labels, onAccept, onReject }: ProposalsConfig): HTMLElement {
  const foot = document.createElement('div');
  foot.className = 'cm-proposal-foot';
  const words = document.createElement('div');
  words.className = 'cm-proposal-why';
  words.textContent = reason;
  if (notice !== null) {
    const line = document.createElement('div');
    line.className = 'cm-proposal-notice';
    line.textContent = notice;
    words.append(line);
  }
  const buttons = document.createElement('div');
  buttons.className = 'cm-proposal-buttons';
  buttons.setAttribute('role', 'group');
  if (takes) {
    buttons.append(button('accept', labels.accept, () => onAccept(id), 'check'));
  }
  buttons.append(button('reject', labels.reject, () => onReject(id), 'cross'));
  foot.append(words, buttons);
  return closed(foot);
}

export function questionCard({ id, text, answers }: ShownQuestion, { labels, onTake, onResolve }: ProposalsConfig): HTMLElement {
  const card = document.createElement('div');
  card.className = 'cm-question';
  const head = document.createElement('div');
  head.className = 'cm-question-head';
  head.innerHTML = changeIcon('question');
  const words = document.createElement('div');
  words.className = 'cm-question-text';
  words.textContent = text;
  head.append(words, button('resolve', labels.resolve, () => onResolve(id), 'check', true));
  card.append(head);
  answers.forEach((answer, index) => {
    const row = document.createElement('div');
    row.className = 'cm-question-answer';
    const wording = document.createElement('span');
    wording.textContent = answer.text;
    const take = button('take', labels.take, () => onTake(id, index), null);
    take.disabled = !answer.takes;
    if (!answer.takes) {
      take.title = labels.takeGone;
    }
    row.append(wording, take);
    card.append(row);
  });
  return closed(card);
}
