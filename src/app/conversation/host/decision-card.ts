// i18n: catalog
/**
 * The decision card above the composer (boards 7a, 7c, 7d): a question,
 * radio options (the recommended one first selected), "Or write your own
 * answer below" and one Send button that names the pick. Two sources:
 * the answer card of the active target's last message (a pick is sent as
 * the owner's next message), and a review that a plugin announces: "Send
 * back with N comments", offered on every target, the Model's too, since
 * it asks the plugin and not the model. The announcement brings what the
 * two answers do, so the card knows no plugin (`plugins/authoring/conversations.md`).
 */
import type { DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { el } from './dom';
import type { TargetController } from './targets';
import { MODEL_TARGET } from './targets-model';

/** The document event by which a plugin announces a review that waits for an answer. */
const REVIEW_PENDING = 'drey:review-pending';

/** `detail` of `drey:review-pending`. */
interface PendingReview {
  /** The reviewed thing as the owner knows it, such as a ticket's id. */
  readonly id: string;
  /** How many comments wait; 0 takes the review back. */
  readonly count: number;
  /** Sends the work back with its comments; false when nothing took it. */
  readonly sendBack: () => boolean;
  /** Accepts the work; false when nothing took it. */
  readonly accept: () => boolean;
}

interface DecisionOption {
  readonly label: string;
  readonly description?: string;
  readonly recommended: boolean;
  /** Runs the pick; resolves false when nothing took it, rejects when it failed. */
  readonly run: () => Promise<boolean>;
}

interface Decision {
  /** Stable while the same question stands, so the pick survives a re-render. */
  readonly key: string;
  readonly question: string;
  readonly options: readonly DecisionOption[];
}

export interface DecisionCard {
  /** The tray element the panel mounts above the composer. */
  readonly node: HTMLElement;
  render(): void;
  destroy(): void;
}

/** `**bold**` runs as <b>, everything else as text -- the question is one line of prose. */
function questionNode(text: string): HTMLElement {
  const line = el('p', 'decision-question');
  text.split('**').forEach((part, index) => {
    if (part === '') {
      return;
    }
    line.appendChild(index % 2 === 1 ? el('b', undefined, part) : document.createTextNode(part));
  });
  return line;
}

/**
 * Review of req-943 (later change): whether the tray may show is its owner's rule (`shown`, the panel's: not over the open
 * chat list); every redraw, its own included, reads it, so none of them brings the tray back.
 */
export function createDecisionCard(api: DreyPluginApi, targets: TargetController, shown: () => boolean = () => true): DecisionCard {
  const node = el('div', 'target-tray');
  node.hidden = true;
  let selected: { key: string; index: number } | null = null;
  /** The review announced last. */
  let review: PendingReview | null = null;
  let sending = false;
  /** Why the last Send failed, shown while its question stands. */
  let failure: { key: string; text: string } | null = null;

  const onReview = (event: Event): void => {
    const detail = (event as CustomEvent<PendingReview>).detail;
    review = detail.count > 0 ? detail : review?.id === detail.id ? null : review;
    render();
  };
  document.addEventListener(REVIEW_PENDING, onReview);

  const current = (): Decision | null => {
    const answer = targets.activeId() === MODEL_TARGET ? null : targets.choices();
    if (answer !== null && (answer.choices ?? []).length > 0 && !targets.busy()) {
      return {
        key: answer.id,
        question: answer.text,
        options: (answer.choices ?? []).map((choice) => ({
          label: choice.label,
          recommended: choice.recommended === true,
          run: () => targets.send(choice.label),
        })),
      };
    }
    if (review !== null) {
      const { id, count, sendBack, accept } = review;
      return {
        key: `review:${id}:${count}`,
        question: api.i18n.t('conversation.review.question', { id }),
        options: [
          {
            label: api.i18n.t('decision.send_back_with_comments', { n: count }),
            description: api.i18n.t('conversation.review.send_back_hint'),
            recommended: true,
            run: async () => sendBack(),
          },
          {
            label: api.i18n.t('decision.accept'),
            description: api.i18n.t('conversation.review.accept_hint', { id }),
            recommended: false,
            run: async () => accept(),
          },
        ],
      };
    }
    return null;
  };

  async function answer(decision: Decision, pick: DecisionOption): Promise<void> {
    sending = true;
    failure = null;
    try {
      const done = await pick.run();
      if (!done && decision.key.startsWith('review:')) {
        review = null;
      }
    } catch (error) {
      failure = { key: decision.key, text: error instanceof Error ? error.message : String(error) };
    } finally {
      sending = false;
    }
    render();
  }

  function render(): void {
    node.textContent = '';
    const decision = current();
    node.hidden = decision === null || !shown();
    if (decision === null) {
      selected = null;
      return;
    }
    if (selected === null || selected.key !== decision.key) {
      const recommended = decision.options.findIndex((option) => option.recommended);
      selected = { key: decision.key, index: Math.max(0, recommended) };
    }
    const pick = decision.options[selected.index] ?? decision.options[0];
    node.appendChild(questionNode(decision.question));
    const group = el('div', 'decision-options');
    group.setAttribute('role', 'radiogroup');
    decision.options.forEach((option, index) => {
      const row = el('button', 'decision-option' + (index === selected?.index ? ' on' : '')) as HTMLButtonElement;
      row.type = 'button';
      row.setAttribute('role', 'radio');
      row.setAttribute('aria-checked', String(index === selected?.index));
      row.appendChild(el('span', 'decision-radio')).appendChild(el('span', 'decision-dot'));
      row.appendChild(el('span', 'decision-label', option.label));
      if (option.description !== undefined) {
        const description = el('span', 'decision-description', option.description);
        description.title = option.description;
        row.appendChild(description);
      } else {
        row.appendChild(el('span', 'decision-description'));
      }
      if (option.recommended) {
        row.appendChild(el('span', 'decision-tag', api.i18n.t('conversation.decision.recommended')));
      }
      row.addEventListener('click', () => {
        selected = { key: decision.key, index };
        render();
      });
      group.appendChild(row);
    });
    node.appendChild(group);
    if (failure?.key === decision.key) {
      const line = el('p', 'decision-error', api.i18n.t('conversation.decision.failed', { error: failure.text }));
      line.setAttribute('role', 'alert');
      node.appendChild(line);
    }
    const foot = el('div', 'decision-foot');
    foot.appendChild(el('span', 'decision-own', api.i18n.t('conversation.decision.own_answer')));
    const send = el('button', 'decision-send', api.i18n.t('conversation.decision.send', { label: pick.label })) as HTMLButtonElement;
    send.type = 'button';
    send.disabled = sending || targets.busy();
    send.addEventListener('click', () => {
      send.disabled = true;
      void answer(decision, pick);
    });
    foot.appendChild(send);
    node.appendChild(foot);
  }

  return {
    node,
    render,
    destroy: () => document.removeEventListener(REVIEW_PENDING, onReview),
  };
}
