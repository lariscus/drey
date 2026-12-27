/**
 * A message of a target's thread as transcript entries (E13-5; split from `target-view.ts` in the review of req-942):
 * his words with their images, the author line, the thinking, the turn's steps, the answer with its buttons and its
 * hover tail, and the cards under it — the worker's questions, a plugin's own cards (req-942), every other card.
 */
import type { ConversationActionNeed, ConversationMessage, ConversationStepEntry, ConversationSteps, DreyPluginApi, TranscriptAction, TranscriptEntry, TranscriptImage } from '../../../../shared/plugin-api/renderer';
import { el } from './dom';
import { proposalNode } from './target-card';
import type { RenderedCards } from './rendered-card';
import type { TargetQuestions } from './target-question';
import { targetUsageNode, usageText } from './target-usage';
import type { TargetController } from './targets';

/** The id of the answer a streaming target is still writing (SDK 1.63, `ConversationTarget.live`). */
export const LIVE_MESSAGE_ID = 'live';

/** A message still being written: the id `live` (SDK 1.63), or one that keeps its landed id (SDK 1.168, req-943). */
function isLive(message: ConversationMessage): boolean {
  return message.id === LIVE_MESSAGE_ID || message.streaming === true;
}

/** `20 s`, `3 min` (req-941): how long an answer took, in the reply's hover tail. */
function took(api: DreyPluginApi, ms: number): string {
  return ms < 60_000
    ? api.i18n.t('conversation.turn.seconds', { n: Math.max(1, Math.round(ms / 1000)) })
    : api.i18n.t('conversation.turn.minutes', { n: Math.round(ms / 60_000) });
}

/** `4s`, `2 min` (req-941): how long a turn thought or its steps ran, after their label. */
function span(api: DreyPluginApi, ms: number | undefined): { duration?: string } {
  if (ms === undefined) {
    return {};
  }
  return {
    duration: ms < 60_000 ? api.i18n.t('conversation.step.seconds', { n: Math.max(1, Math.round(ms / 1000)) }) : api.i18n.t('conversation.turn.minutes', { n: Math.round(ms / 60_000) }),
  };
}

/** Whether the host has what a message's button needs (SDK 1.166 `needs`), judged as it draws. */
function needMet(api: DreyPluginApi, need: ConversationActionNeed | undefined): boolean {
  return need === undefined || (need === 'open-note' && api.documents.active() !== null);
}

/**
 * The message's own buttons (SDK 1.166, req-941): `copy` the host's, every other the target's `actOnMessage` — never a
 * card's `act` (review of req-941); a target without it gets none, and the message being written has none.
 */
function messageActions(api: DreyPluginApi, targets: TargetController, message: ConversationMessage): TranscriptAction[] {
  if (isLive(message)) {
    return [];
  }
  const own = targets.messageActions();
  return (message.actions ?? []).flatMap((action): TranscriptAction[] => {
    if (action.id === 'copy') {
      return [copyAction(api, message.text)];
    }
    if (!own) {
      return [];
    }
    const resting = action.disabled === true || targets.busy() || !needMet(api, action.needs);
    return [
      {
        id: action.id,
        label: action.label,
        ...(action.icon !== undefined ? { icon: action.icon } : {}),
        ...(resting ? { disabled: true } : {}),
        run: () => void targets.actMessage(message.id, action.id),
      },
    ];
  });
}

function copyAction(api: DreyPluginApi, text: string): TranscriptAction {
  return {
    id: 'copy',
    label: api.i18n.t('conversation.thread.copy'),
    icon: 'copy',
    run: () => {
      void navigator.clipboard.writeText(text).catch(() => undefined); // access denied: nothing useful to do here
    },
  };
}

/** A `src` the host draws (review of req-941): an inline picture only — no remote, no `file:`, since a model's words may name it. */
const SAFE_SRC = /^(data:image\/|blob:)/i;

/** A vault-relative path that stays in its vault: not absolute, no `..` segment, no drive. */
function insideVault(path: string): boolean {
  return path !== '' && !/^([a-z]:|[\\/])/i.test(path) && !path.split(/[\\/]/).includes('..');
}

/**
 * The owner's images (SDK 1.166, req-941): a vault image, read from its `vaultId` (the active vault when absent), opens
 * in its tab on a click; a `src` is drawn only when it is an inline picture, else the `path` stands in. A path that
 * leaves its vault is dropped, and with no source left the image is too.
 */
function messageImages(api: DreyPluginApi, message: ConversationMessage): TranscriptImage[] {
  return (message.images ?? []).flatMap((image): TranscriptImage[] => {
    const path = image.path !== undefined && insideVault(image.path) ? image.path : undefined;
    const src = image.src !== undefined && SAFE_SRC.test(image.src) ? image.src : undefined;
    if (path === undefined && src === undefined) {
      return [];
    }
    const vault = image.vaultId !== undefined ? { vaultId: image.vaultId } : {};
    return [
      {
        alt: image.alt,
        ...(src !== undefined ? { src } : {}),
        ...(path !== undefined ? { path, ...vault, open: () => void api.documents.open(path, undefined, vault) } : {}),
        ...(image.title !== undefined ? { title: image.title } : {}),
      },
    ];
  });
}

/** The cards a thread keeps state for across redraws: the worker's questions, and the cards a plugin draws (req-942). */
export interface ThreadCards {
  readonly questions: TargetQuestions;
  readonly rendered: RenderedCards;
}

/**
 * A turn's steps in their order (SDK 1.166): since SDK 1.167 a step may be a card a plugin draws (req-942). `entries`
 * stands in for `tools` only where it holds a step — an empty list leaves the tool calls to show (review of req-942).
 */
export function turnSteps(steps: ConversationSteps): readonly ConversationStepEntry[] {
  return steps.entries !== undefined && steps.entries.length > 0 ? steps.entries : steps.tools.map((tool) => ({ tool }));
}

/** The owner's list of blocked sites, in his program for text files. */
function opensList(api: DreyPluginApi): TranscriptAction {
  return { id: 'blocked-sites', label: api.i18n.t('conversation.step.page.open_list'), run: () => void window.dreyApi?.openBlockedSites?.() };
}

function stepEntries(api: DreyPluginApi, cards: ThreadCards, key: string, steps: ConversationSteps): TranscriptEntry[] {
  return turnSteps(steps).map((step, index): TranscriptEntry => {
    const stepKey = `${key}.c${index}`;
    if ('card' in step) {
      return cards.rendered.entry(stepKey, step.card);
    }
    const { opens } = step.tool;
    return { kind: 'tool', key: stepKey, step: true, tool: step.tool, ...(opens === undefined ? {} : { action: opensList(api) }) };
  });
}

/** One message of a target's thread as transcript entries. */
export function messageEntries(api: DreyPluginApi, targets: TargetController, cards: ThreadCards, message: ConversationMessage): TranscriptEntry[] {
  const key = `m:${message.id}`;
  // req-528: the message's stamp rides on its entries, for the transcript's day labels.
  const stamp = message.at !== undefined ? { at: message.at } : {};
  // An open question lives in the decision card above the composer, not twice (board 7a).
  const open = message.cards?.find((card) => card.kind === 'choices');
  if (open !== undefined && open.text === message.text && !targets.busy() && (open.choices ?? []).length > 0) {
    return [];
  }
  if (message.error !== undefined) {
    return [{ kind: 'error', key, label: message.error.title, text: message.error.lines.join('\n') }];
  }
  if (message.role === 'user') {
    const images = messageImages(api, message);
    const actions = messageActions(api, targets, message);
    const given = message.given;
    return [
      { kind: 'user', key, markdown: message.text, ...(images.length > 0 ? { images } : {}), ...(actions.length > 0 ? { actions } : {}), ...stamp },
      ...(given === undefined ? [] : [{ kind: 'given' as const, key: `${key}.given`, label: api.i18n.t('conversation.turn.given', { count: given.length }), items: given, ...stamp }]),
    ];
  }
  const out: TranscriptEntry[] = [];
  const live = isLive(message);
  if (message.author !== undefined || message.via !== undefined) {
    // "Paul via Mission Control": plain words above the answer (board 7a).
    out.push({ kind: 'notice', key: `${key}.who`, tone: 'quiet', text: [message.author, message.via].filter((part) => part !== undefined && part !== '').join(' · '), ...stamp });
  }
  if (message.thought !== undefined && message.thought !== '') {
    out.push({ kind: 'thinking', key: `${key}.think`, text: message.thought, ...(live ? { live: true } : {}), ...span(api, message.thinkingMs), ...stamp });
  }
  if (message.steps !== undefined && turnSteps(message.steps).length > 0) {
    // SDK 1.166 (req-941): the turn's own steps, as the target words them, folded into the turn's one quiet line.
    const steps = message.steps;
    out.push({
      kind: 'fold',
      key: `${key}.tools`,
      label: steps.label,
      steps: true,
      ...(steps.alert !== undefined ? { alert: steps.alert } : {}),
      ...span(api, steps.ms),
      ...stamp,
      entries: stepEntries(api, cards, key, steps),
    });
  }
  if (message.progress !== undefined && message.progress !== '') {
    // SDK 1.66: one quiet line while the answer is written but not yet shown.
    out.push({ kind: 'notice', key: `${key}.progress`, tone: 'quiet', text: message.progress });
  }
  if (message.text !== '') {
    // SDK 1.166 (req-941): the target's own buttons; absent, the host's Copy.
    const actions = message.actions === undefined ? [copyAction(api, message.text)] : messageActions(api, targets, message);
    // req-546 (board 7aj): the usage line, the manifest in its hover record; since req-848 the tail of the reply's hover
    // row (SDK 1.143 `metaNode`), never a line of its own at rest. req-941: how long the answer took follows it.
    const usage = message.usage !== undefined && !live ? usageText(api, message.usage) : null;
    // SDK 1.168 (req-943): without a usage record the model leads the tail (*glm-5.3-flash · 20 s*).
    const elapsed = message.durationMs !== undefined && !live ? took(api, message.durationMs) : null;
    const model = usage === null && message.model !== undefined && message.model !== '' && !live ? message.model : null;
    const duration = model !== null ? [model, elapsed].filter((part) => part !== null).join(' · ') : elapsed; // i18n-ignore: the separator of the hover tail
    const tail = (): HTMLElement => {
      const node = targetUsageNode(api, message) ?? el('span', 'usage-line');
      if (duration !== null) {
        node.append(` · ${duration}`); // i18n-ignore: the separator of the hover tail, as the usage line writes it
      }
      return node;
    };
    out.push({
      kind: 'reply',
      key: `${key}.text`,
      markdown: message.text,
      ...(live ? { live: true } : actions.length > 0 ? { actions } : {}),
      ...(usage !== null ? { meta: `${usage}|${JSON.stringify(message.usage)}|${duration ?? ''}`, metaNode: tail } : duration !== null ? { meta: duration } : {}),
      ...stamp,
    });
  }
  (message.cards ?? []).forEach((card, index) => {
    // req-899 (SDK 1.157): a card that asks him is the one question card, with its own Send.
    if (card.question !== undefined) {
      out.push(cards.questions.entry(`${key}.card${index}`, { ...card, question: card.question }));
      return;
    }
    if (card.render !== undefined) {
      // req-942 (SDK 1.167): a card a plugin draws; its text where none does.
      out.push(cards.rendered.entry(`${key}.card${index}`, card));
      return;
    }
    // Answer cards live above the composer, not in the thread.
    if (card.kind !== 'choices') {
      out.push({
        kind: 'custom',
        key: `${key}.card${index}`,
        version: `${targets.busy() ? 1 : 0}|${JSON.stringify(card)}`,
        render: () => proposalNode(targets, card),
      });
    }
  });
  return out;
}
