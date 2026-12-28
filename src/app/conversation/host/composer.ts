/**
 * The base host's composer (req-938, req-945): the draft of each conversation, the input with the `/` menu over the
 * base's slash sources, the chips and attachments, the `+` menu, the model menu, the microphone, Send and Stop.
 * What a conversation keeps of it itself — its note and selection, what it attached, staging, its attach rows, the
 * queue of a message sent while it answers (req-464) — is `ConversationTarget.composer` (SDK 1.172), or a guest's parts
 * where it takes them (SDK 1.174); without either the attachments are kept here and the rest is not drawn.
 *
 * What it sends and queues: `composer-send.ts`; its DOM: `composer-parts.ts`; the input: `composer-input.ts`; the model
 * button: `composer-model.ts`; dictating with a plugin: `composer-listening.ts`, a conversation by voice: `composer-talk.ts`.
 */
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ComposerChipsHandle, ConversationPanelApi } from '../panel-api';
import { openAttachMenu, type AttachSection } from './attach-menu';
import { mountInput, type ComposerView } from './composer-input';
import { CHOOSE_MODEL, mountModelButton, type ModelButton } from './composer-model';
import { ComposerListening } from './composer-listening';
import { composerFrame, leadChips, responderOnScreen, senderChips, slashOf, type ComposerFrame } from './composer-parts';
import { ComposerSender } from './composer-send';
import { ComposerTalk } from './composer-talk';
import { sideSections, SideWatch, stageFromEvent } from './composer-side';
import { el } from './dom';
import type { DraftStore } from './drafts';
import { escapeIn } from './listening-escape';
import { ListeningSigns } from './listening-signs';
import { homeOf } from './place';
import { applySendButton } from './send-button';
import { SendRing } from './send-ring';
import type { TargetController } from './targets';
import { PUT } from './typed-words';

/** The draft of each conversation, and which conversation is on screen. */
export interface ComposerConversation {
  readonly drafts: DraftStore;
  key(): string;
  /** D-151: a message went out in the conversation on screen. */
  sent?(): void;
  /** He goes on from the answer on screen: he pressed Stop, or sends a message (told before it goes out). */
  left?(): void;
  /** The plugins' strips of the place `composer` (SDK 1.234), for the tool row. */
  readonly strips?: HTMLElement;
  /** What a plugin dictates with (SDK 1.251). */
  readonly dictation?: Pick<ConversationHostParts, 'dictation' | 'microphone'>;
  /** A conversation by voice over the field (SDK 1.254). */
  readonly talk?: ComposerTalk;
}

const NO_DICTATION: Pick<ConversationHostParts, 'dictation' | 'microphone'> = { dictation: () => null, microphone: () => Promise.resolve('allowed') };

export interface Composer {
  /** Re-reads the send button's state, the chips and the model. */
  render(): void;
  setText(text: string): void;
  focus(): void;
  /** The microphone, pressed from elsewhere. */
  dictate(): void;
  destroy(): void;
}

/** Builds the composer at the end of `panel`; it is mounted before the editor view, so CodeMirror measures a live element. */
export function mountComposer(panel: HTMLElement, api: ConversationPanelApi, targets: TargetController, conversation: ComposerConversation): Composer {
  return new HostComposer(panel, api, targets, conversation);
}

class HostComposer implements Composer {
  private shownKey: string;
  private profile: string | null = null;
  private view: ComposerView | null = null;
  /** req-850: the reference the composer last showed, so a new one takes the focus once. */
  private shownReference: string | null = null;
  private readonly placeholder = el('span', 'composer-placeholder', '');
  private readonly sender: ComposerSender;
  private readonly chips: ComposerChipsHandle;
  private readonly model: ModelButton;
  private readonly sideWatch: SideWatch;
  private readonly frame: ComposerFrame;
  private readonly signs: ListeningSigns;
  private readonly listening: ComposerListening;
  private readonly talk: ComposerTalk;
  /** The text of the field is changed from here, not by him. */
  private putting = false;
  private readonly offEscape: () => void;
  private readonly resize: ResizeObserver;
  private readonly offDrafts: () => void;

  constructor(
    private readonly panel: HTMLElement,
    private readonly api: ConversationPanelApi,
    private readonly targets: TargetController,
    private readonly conversation: ComposerConversation,
  ) {
    this.shownKey = conversation.key();
    this.sender = new ComposerSender({
      targets,
      drafts: conversation.drafts,
      key: () => this.shownKey,
      typed: () => this.typed(),
      setText: (text) => this.setText(text),
      chips: () => this.chips.chips(),
      changed: () => (this.chips.render(), this.paintSend()),
    });
    const onScreen = (): ReturnType<typeof responderOnScreen> => responderOnScreen(targets);
    this.chips = senderChips(api, this.sender, { panel, onScreen, lead: () => leadChips(targets, this.sender.side()?.leads?.()) });
    this.sideWatch = new SideWatch(() => this.chips.render());
    this.model = mountModelButton(api, onScreen, () => this.talk.hold(), (profile) => this.answersAs(profile));
    this.frame = composerFrame(api, { chips: this.chips, model: this.model.node, strips: conversation.strips }, () => this.dictate());
    this.signs = new ListeningSigns(api, { box: this.frame.box, button: this.frame.dictation.button, spacer: this.frame.spacer, placeholder: this.placeholder, system: api.dictation.available, written: () => this.view?.requestMeasure({ read: () => undefined, write: () => this.size() }) });
    this.talk = conversation.talk ?? new ComposerTalk(targets);
    this.listening = this.listeningOf();
    this.offEscape = escapeIn(panel, () => this.quiet());
    panel.appendChild(this.frame.composer);
    this.resize = new ResizeObserver(() => this.sized());
    this.resize.observe(panel);
    this.listen();
    panel.addEventListener(CHOOSE_MODEL, (event) => event.target instanceof HTMLElement && this.model.open(event.target));
    this.model.show();
    this.view = this.input();
    // What was kept for this conversation while no panel showed it (an unsent draft, words it put there itself).
    this.setText(conversation.drafts.text(this.shownKey));
    this.offDrafts = conversation.drafts.onChange(() => this.followDraft());
  }

  render(): void {
    this.followDraft();
    // Review of B1: a queue goes out only where it was typed — another conversation on screen gives it back.
    this.sender.follow();
    this.model.show();
    this.sideWatch.follow(this.sender.side());
    const target = this.targets.active();
    this.invite();
    this.listening.render();
    this.frame.plus.hidden = this.attachRows().length === 0;
    this.frame.box.classList.toggle('is-accent', this.targets.thread()?.reference?.emphasis === 'accent');
    this.paintSend();
    this.chips.render();
    const reference = this.targets.thread()?.reference?.id ?? null;
    if (reference !== null && reference !== this.shownReference) {
      this.focus();
    }
    this.shownReference = reference;
  }

  private answersAs(profile: string | null): void {
    if (profile !== this.profile) {
      this.profile = profile;
      this.invite();
    }
  }

  private invite(): void {
    const target = this.targets.active();
    const named = this.profile ?? target?.label;
    this.signs.placeholder(target === null ? '' : (this.profile === null && target.placeholder) || this.api.i18n.t('conversation.composer.placeholder_target', { target: named ?? '' }));
  }

  setText(text: string): void {
    const view = this.view;
    if (view !== null && (text !== '' || this.typed() !== '')) {
      this.putting = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: text.length }, userEvent: PUT });
      this.putting = false;
    }
    this.size();
  }

  focus(): void {
    this.view?.focus();
  }

  dictate(): void {
    this.focus();
    if (this.talk.press()) {
      return;
    }
    if (this.listening.offered) {
      this.listening.press();
    } else {
      this.frame.dictation.system();
    }
  }

  destroy(): void {
    this.offEscape();
    this.talk.over();
    this.listening.leave();
    this.offDrafts();
    this.sender.destroy();
    this.resize.disconnect();
    this.model.destroy();
    this.sideWatch.destroy();
    this.chips.destroy();
    this.view?.destroy();
    this.view = null;
  }

  private listeningOf(): ComposerListening {
    const field = { key: () => this.conversation.key(), homeOf: (key: string) => homeOf(this.targets, key), send: () => this.send() };
    const { drafts, dictation: parts = NO_DICTATION } = this.conversation;
    const listening = new ComposerListening({ ...field, api: this.api, parts, signs: this.signs, drafts, view: () => this.view, talk: this.talk });
    this.talk.attach({ ...field, listening, ring: new SendRing(this.frame.send), focus: () => this.focus() });
    return listening;
  }

  private typed(): string {
    return this.view?.state.doc.toString() ?? '';
  }

  /** The input shows the draft of the conversation on screen, also when that one changed or its words went elsewhere. */
  private followDraft(): void {
    const { drafts, key } = this.conversation;
    this.listening.follow();
    this.talk.follow();
    this.shownKey = key();
    const text = drafts.text(this.shownKey);
    if (text !== this.typed()) {
      this.setText(text);
    }
  }

  /** A panel that is no longer to be seen does not listen: nothing on screen would say so. */
  private sized(): void {
    if (this.panel.clientHeight === 0) {
      this.quiet();
    }
    this.size();
  }

  /** Ends the conversation by voice, or the microphone; false when there was neither. */
  private quiet(): boolean {
    return this.talk.over() || this.listening.finish();
  }

  /** Auto-grow: one line tall, growing with its content up to a share of the panel, then scrolling inside. */
  private size(): void {
    if (this.view !== null) {
      const cap = Math.max(88, Math.min(300, Math.round(this.panel.clientHeight * 0.4)));
      this.frame.host.style.height = `${Math.round(Math.min(this.view.contentHeight, cap))}px`;
    }
  }

  private attachRows(): readonly AttachSection[] {
    return sideSections(this.sender.side(), { anchor: this.frame.plus, above: this.frame.box }, () => this.talk.hold());
  }

  private paintSend(): void {
    applySendButton(this.frame.send, this.sender.mode(), this.targets.active()?.responder === undefined, this.api.i18n);
  }

  private send(): void {
    if (this.talk.active && this.listening.loading && this.typed().trim() === '') {
      return; // there is nothing yet, and the microphone is about to open
    }
    if (this.listening.holdSend(() => this.talk.sending())) {
      return;
    }
    const message = this.typed().trim();
    if (this.view === null || this.targets.active() === null || message === '') {
      return;
    }
    this.setText('');
    this.conversation.left?.();
    this.sender.submit(message);
    this.conversation.sent?.();
    this.talk.sent();
  }

  private stop(): boolean {
    if (!this.frame.send.classList.contains('stop')) {
      return false;
    }
    this.conversation.left?.();
    this.sender.stop();
    return true;
  }

  private listen(): void {
    const { plus, send, box, composer, host } = this.frame;
    host.addEventListener('pointerdown', () => this.talk.selecting(this.typed()));
    plus.addEventListener('click', () => openAttachMenu(this.api, plus, this.attachRows(), { above: box, closed: this.talk.hold() }));
    send.addEventListener('click', () => {
      if (!this.stop()) {
        this.send();
      }
    });
    const visited = (): void => this.sender.side()?.visited?.();
    composer.addEventListener('pointerenter', visited);
    composer.addEventListener('focusin', visited);
  }

  private input(): ComposerView | null {
    const slash = slashOf(this.api, this.targets, () => this.view);
    return mountInput(this.api.editor.cm, this.frame.host, {
      placeholder: this.placeholder,
      completions: [slash, this.chips.mentions],
      words: this.conversation.drafts.words,
      // req-945 B1: files pasted or dropped go to the conversation that stages them; without one, as before.
      stage: (event) => stageFromEvent(this.sender.side(), event),
      changed: (text, place) => {
        if (this.listening.changed(place) && !this.putting) {
          this.talk.typing();
        }
        this.sender.side()?.draft?.(text, !this.putting);
        this.conversation.drafts.set(this.shownKey, text);
        this.frame.dictation.line.hidden = true;
        this.size();
        this.paintSend();
      },
      selecting: () => this.talk.selecting(this.typed()),
      send: () => this.send(),
      stop: () => this.quiet() || this.stop(),
    });
  }
}
