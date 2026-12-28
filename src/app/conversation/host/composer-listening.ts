/**
 * Dictating into the composer with a plugin's recognition (SDK 1.251): one run at a time, its state in the field and its
 * words in the text, where the caret stood. The plugin never sees the field. Words that come after another chat is on
 * screen go into the draft of the chat they were said in.
 */
import type { DictationEnd, DictationListener, DictationSource } from '../../../../shared/plugin-api/renderer';
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ConversationPanelApi } from '../panel-api';
import type { ComposerView } from './composer-input';
import type { ComposerTalk } from './composer-talk';
import { changed, DictatedRange, type TextChange } from './dictated-range';
import type { DraftStore } from './drafts';
import type { ListeningLook, ListeningSigns } from './listening-signs';

export interface ListeningDeps {
  readonly api: Pick<ConversationPanelApi, 'i18n' | 'ui'>;
  readonly parts: Pick<ConversationHostParts, 'dictation' | 'microphone'>;
  readonly signs: ListeningSigns;
  readonly drafts: DraftStore;
  view(): ComposerView | null;
  /** The key of the conversation on screen, and where the words of an older key belong now. */
  key(): string;
  homeOf(key: string): string;
  send(): void;
  /** The conversation that listens over the field (SDK 1.254). */
  readonly talk: Pick<ComposerTalk, 'words' | 'over' | 'changed'>;
}

interface Run {
  readonly source: DictationSource;
  readonly range: DictatedRange;
  key: string;
  /** Another chat is on screen, or no composer any more. */
  away: boolean;
  handle: { finish(): void } | null;
  state: 'loading' | 'listening' | 'unheard' | 'closing';
  /** Enter was pressed: the message goes out with the last word. */
  send: boolean;
}

export class ComposerListening {
  private run: Run | null = null;
  private refused: string | null = null;
  /** A run is to begin once the one that stands is over. */
  private next = false;
  /** The change of the text that comes from here. */
  private writing = false;

  constructor(private readonly deps: ListeningDeps) {}

  /** Whether the microphone of the field is a plugin's now. */
  get offered(): boolean {
    return this.run !== null || this.deps.parts.dictation()?.ready() === true;
  }

  /** Whether a run stands, and whether only its last words are still to come. */
  get open(): boolean {
    return this.run !== null;
  }

  get closing(): boolean {
    return this.run?.state === 'closing';
  }

  get loading(): boolean {
    return this.run?.state === 'loading';
  }

  /** Why the microphone did not open the last time. */
  get refusal(): string | null {
    return this.refused;
  }

  /** What stands in the empty field instead of its own words. */
  placeholder(): string | null {
    const { t } = this.deps.api.i18n;
    const state = this.run?.state;
    return state === 'loading' ? t('conversation.composer.listen_loading') : state === 'listening' ? t('conversation.composer.listening') : state === 'unheard' ? t('conversation.composer.listen_unheard') : this.deps.talk.words;
  }

  /** The microphone was pressed: starts, or ends what runs. */
  press(): void {
    if (this.run === null) {
      this.start();
    } else {
      this.finish();
    }
  }

  /** A run that stands is ended first, and its last words are waited for. */
  start(): void {
    const source = this.deps.parts.dictation();
    if (this.run !== null) {
      this.next = true;
      this.finish();
    } else if (source !== null) {
      void this.begin(source);
    }
  }

  /** Ends the microphone; the words stay, and nothing goes out by itself. */
  keep(): void {
    this.next = false;
    if (this.run !== null) {
      this.run.send = false;
      this.finish();
    }
  }

  /** Ends the microphone; the words that are still on their way come. False when it was off already. */
  finish(): boolean {
    const { run } = this;
    if (run === null || run.state === 'closing') {
      return false;
    }
    if (run.handle === null) {
      this.end(run);
      this.follows();
    } else {
      this.show(run, 'closing');
      run.handle.finish();
    }
    return true;
  }

  /** Enter: true when the message goes out later, with the last word; `held` is told before it can go. */
  holdSend(held: () => void): boolean {
    const { run } = this;
    if (run === null || run.away) {
      return false;
    }
    if (run.handle === null) {
      this.end(run);
      return false;
    }
    run.send = true;
    held();
    this.finish();
    return true;
  }

  /** The text of the field changed. Typing ends the microphone. False: the change came from here. */
  changed(place: (at: number) => number): boolean {
    if (!this.writing && this.run !== null && !this.run.away) {
      this.run.range.follow(place);
      this.finish();
    }
    return !this.writing;
  }

  /** Before the field shows the conversation on screen. */
  follow(): void {
    const { run, deps } = this;
    if (run === null || run.away) {
      return;
    }
    if (deps.homeOf(run.key) === deps.key()) {
      run.key = deps.key();
    } else {
      this.leave();
    }
  }

  /** Draws the signs again; a plugin that went takes its run along. */
  render(): void {
    const { run } = this;
    if (run !== null && this.deps.parts.dictation() !== run.source) {
      run.handle?.finish();
      this.next = false;
      this.end(run);
      this.unsent(run);
    }
    this.paint();
  }

  /** Another chat is on screen, or the composer goes: what is still to come is for the draft. */
  leave(): void {
    const { run } = this;
    if (run !== null) {
      this.unsent(run);
      run.away = true;
      this.finish();
    }
  }

  private async begin(source: DictationSource): Promise<void> {
    const at = this.deps.view()?.state.selection.main.to ?? 0;
    const run: Run = { source, range: new DictatedRange(at), key: this.deps.key(), away: false, handle: null, state: 'loading', send: false };
    this.run = run;
    this.refuse(null);
    this.paint();
    const access = await this.deps.parts.microphone(true);
    if (this.run !== run) {
      return;
    }
    if (access === 'forbidden') {
      this.over(run, { kind: 'refused', reason: this.deps.api.i18n.t('conversation.composer.listen_forbidden') });
      return;
    }
    run.handle = source.start(this.listener(run));
  }

  private listener(run: Run): DictationListener {
    const current = (act: () => void): void => {
      if (this.run === run) {
        act();
      }
    };
    return {
      state: (state) => current(() => this.show(run, run.state === 'closing' ? 'closing' : state)),
      level: (level) => current(() => this.deps.signs.level(level)),
      words: (words) => current(() => this.write(run, (text) => run.range.hold(text, words))),
      ended: (end) => current(() => this.over(run, end)),
    };
  }

  private over(run: Run, end: DictationEnd): void {
    this.write(run, (text) => run.range.close(text));
    this.refuse(end.kind === 'refused' ? end.reason : null);
    this.end(run);
    if (end.kind === 'refused') {
      this.deps.talk.over();
    }
    if (run.send && end.kind === 'finished') {
      this.deps.send();
    } else {
      this.unsent(run);
    }
    this.follows();
  }

  /** The run that waited for the end of another one. */
  private follows(): void {
    if (this.next && this.run === null) {
      this.next = false;
      this.start();
    }
  }

  private refuse(reason: string | null): void {
    if (reason !== this.refused) {
      this.refused = reason;
      this.deps.talk.changed();
    }
  }

  /** Enter was pressed and the message does not go out after all: the user is told. */
  private unsent(run: Run): void {
    if (run.send) {
      run.send = false;
      this.deps.api.ui.toast({ text: this.deps.api.i18n.t('conversation.composer.listen_unsent') });
    }
  }

  private end(run: Run): void {
    if (this.run === run) {
      this.run = null;
      void this.deps.parts.microphone(false);
      this.paint();
    }
  }

  private show(run: Run, state: Run['state']): void {
    if (state === 'closing' && run.state !== 'closing') {
      void this.deps.parts.microphone(false);
    }
    run.state = state;
    this.paint();
  }

  private write(run: Run, change: (text: string) => TextChange | null): void {
    const view = this.deps.view();
    if (run.away || view === null) {
      const key = this.deps.homeOf(run.key);
      const text = this.deps.drafts.text(key);
      const made = change(text);
      if (made !== null) {
        if (this.deps.drafts.words.of(text) === true) {
          this.deps.drafts.words.add(changed(text, made));
        }
        this.deps.drafts.set(key, changed(text, made));
      }
      return;
    }
    const caret = view.state.selection.main;
    const before = run.range.end;
    const made = change(view.state.doc.toString());
    if (made !== null) {
      const follows = caret.from === caret.to && caret.to === before;
      this.writing = true;
      view.dispatch({ changes: made, ...(follows ? { selection: { anchor: made.from + made.insert.length } } : {}), scrollIntoView: follows });
      this.writing = false;
    }
  }

  /** Draws the signs, also after other words are to stand in the empty field. */
  paint(): void {
    const { run, refused } = this;
    const look: ListeningLook = run === null ? (refused === null ? 'off' : 'refused') : run.state === 'loading' ? 'loading' : run.state === 'closing' ? 'closing' : 'on';
    this.deps.signs.show(this.offered ? { look, refused } : null, this.placeholder());
  }
}
