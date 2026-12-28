/**
 * The parts of the base composer that are only DOM or only read the conversation on screen (split from `composer.ts`,
 * req-945 B2): its frame, the chip row over the sender, the dictation, the lead chips.
 */
import type { CompletionContext, CompletionSource } from '@codemirror/autocomplete';
import type { ConversationComposer } from '../../../../shared/plugin-api/renderer';
import type { ComposerChipsHandle, ComposerLeadChip, ConversationPanelApi } from '../panel-api';
import { createComposerChips } from './composer-chips';
import type { ResponderOnScreen } from './composer-model';
import type { ComposerSender } from './composer-send';
import { el, icon, type IconName } from './dom';
import type { ComposerView } from './composer-input';
import { applySendButton } from './send-button';
import { slashCompletionSource } from './slash';
import type { TargetController } from './targets';

export function toolButton(className: string, iconName: IconName): HTMLButtonElement {
  const node = el('button', `icon-btn ${className}`) as HTMLButtonElement;
  node.type = 'button';
  node.appendChild(icon(iconName));
  return node;
}

/** The composer's frame: the input's host and the buttons the composer fills and listens to. */
export interface ComposerFrame {
  readonly composer: HTMLElement;
  readonly box: HTMLElement;
  readonly host: HTMLElement;
  readonly plus: HTMLButtonElement;
  readonly send: HTMLButtonElement;
  /** The free room of the tool row, before the model's name. */
  readonly spacer: HTMLElement;
  readonly dictation: Dictation;
}

export function composerFrame(api: ConversationPanelApi, parts: { readonly chips: ComposerChipsHandle; readonly model: HTMLElement; readonly strips?: HTMLElement | undefined }, press: () => void): ComposerFrame {
  const host = el('div', 'composer-input');
  const send = el('button', 'send') as HTMLButtonElement;
  send.type = 'button';
  applySendButton(send, 'send', true, api.i18n);
  const plus = toolButton('plus', 'paperclip');
  plus.title = api.i18n.t('conversation.attach.button');
  plus.setAttribute('aria-label', plus.title);
  plus.setAttribute('aria-haspopup', 'menu');
  const dictation = dictationOf(api, press);
  const row = el('div', 'composer-row');
  row.append(host);
  const meta = el('div', 'composer-meta');
  const spacer = el('span', 'meta-spacer');
  // Two groups: where they do not fit beside each other the second goes below, so that the model keeps its name.
  const [what, speak] = [el('div', 'meta-what'), el('div', 'meta-speak')];
  what.append(plus, parts.chips.tools, spacer, parts.model);
  speak.append(...(parts.strips === undefined ? [] : [parts.strips]), dictation.button, send);
  meta.append(what, speak);
  const box = el('div', 'composer-box');
  box.append(parts.chips.row, row, dictation.line, meta);
  const composer = el('footer', 'assistant-composer');
  composer.append(box);
  return { composer, box, host, plus, send, spacer, dictation };
}

/** The microphone: Windows voice typing into the focused input (req-876), or a plugin's recognition. Hidden where there is neither. */
export interface Dictation {
  readonly button: HTMLButtonElement;
  readonly line: HTMLElement;
  /** Windows voice typing. */
  system(): void;
}

function dictationOf(api: ConversationPanelApi, press: () => void): Dictation {
  const button = toolButton('mic', 'mic');
  button.title = api.i18n.t('conversation.composer.dictate_title');
  button.setAttribute('aria-label', api.i18n.t('conversation.composer.dictate'));
  button.hidden = !api.dictation.available;
  const line = el('p', 'composer-dictation');
  line.hidden = true;
  button.addEventListener('click', press);
  const system = (): void =>
    void api.dictation.start().then((result) => {
      line.textContent = result.ok ? '' : api.i18n.t('conversation.composer.dictation_failed');
      line.hidden = result.ok;
    });
  return { button, line, system };
}

/**
 * What a target has loaded by itself (the ticket it shapes), a chip not the owner's to drop; and req-850's card the
 * next message refers to (*Revise*), whose × drops the reference — the text stays.
 */
export function leadChips(targets: TargetController, own: ReturnType<NonNullable<ConversationComposer['leads']>> = []): readonly ComposerLeadChip[] {
  const reference = targets.thread()?.reference;
  return [
    ...own.map(({ label, dropTitle, drop }) => ({ label, look: 'lead', drop: { title: dropTitle, run: drop } })), // i18n-ignore: a class name
    ...(targets.thread()?.attached ?? []).map((label) => ({ label, look: 'target-attached' })), // i18n-ignore: a class name
    ...(reference === undefined ? [] : [{ label: reference.label, look: reference.emphasis === 'accent' ? 'reference is-accent' : 'reference', drop: { title: reference.drop, run: () => void targets.act(reference.id, 'drop-reference') } }]), // i18n-ignore: a class name
  ];
}

/** Who answers on screen: a conversation with a responder of its own (SDK 1.174) is that responder's, with its chat. */
export function responderOnScreen(targets: TargetController): ResponderOnScreen {
  const target = targets.active();
  if (target === null) {
    return { id: '', name: '', conversation: { id: null } };
  }
  if (target.responder === undefined) {
    return { id: target.id, name: target.label, conversation: { id: null } };
  }
  const { id = null, newChat } = targets.thread() ?? {};
  // A new chat by its token: what is picked for it must be found again when its first message goes out.
  return { id: target.responder, name: '', conversation: { id, ...(id !== null || newChat === undefined ? {} : { newChat }) } };
}

/** The chip row over the sender: what a conversation keeps itself, the attachments, the queue, the lead chips. */
export function senderChips(api: ConversationPanelApi, sender: ComposerSender, parts: { readonly panel: HTMLElement; onScreen(): ResponderOnScreen; lead(): readonly ComposerLeadChip[] }): ComposerChipsHandle {
  const chips: ComposerChipsHandle = createComposerChips(api, {
    context: () => ({ responderId: parts.onScreen().id, conversation: parts.onScreen().conversation }),
    note: () => sender.side()?.note() ?? null,
    dropNote: () => sender.side()?.dropNote(),
    noteRefused: () => sender.side()?.noteRefused?.() ?? null,
    selection: () => sender.side()?.selection() ?? null,
    dropSelection: () => sender.side()?.dropSelection(),
    attachments: () => sender.attached(),
    attach: (attachment) => (sender.attach(attachment), chips.render()),
    detach: (attachment) => (sender.detach(attachment), chips.render()),
    queued: () => sender.queued(),
    dropQueued: () => (sender.dropQueued(), chips.render()),
    lead: () => parts.lead(),
    mentions: (query) => sender.side()?.mentions?.(query) ?? Promise.resolve([]),
    // Above the chips, the panel's width: the selection chip's hover card opens upward, never over the input (board B).
    area: () => {
      const bounds = parts.panel.getBoundingClientRect();
      return { left: bounds.left, top: 0, right: bounds.right, bottom: chips.row.getBoundingClientRect().top };
    },
  });
  return chips;
}

/** req-537 / req-881 (SDK 1.164): `/` at the start lists the base's slash sources for the conversation on screen. */
export function slashOf(api: ConversationPanelApi, targets: TargetController, input: () => ComposerView | null): CompletionSource {
  const { cm } = api.editor;
  return slashCompletionSource(
    (query, onLate) => {
      const { id, conversation } = responderOnScreen(targets);
      return api.conversations.slash(query, { responderId: id, conversation }, onLate);
    },
    (context: CompletionContext) => {
      const view = (context as { view?: unknown }).view;
      if (view !== undefined && view === input()) {
        cm.autocomplete.startCompletion(view as Parameters<typeof cm.autocomplete.startCompletion>[0]);
      }
    },
  );
}
