/**
 * Pointing at an element, on the window's side (ADR-0158): in which tab the owner points, and the note he writes about
 * the element he picked. A note belongs to its tab and waits there: another tab in front, or a page that loads again by
 * itself, takes nothing away, for all it needs was read when he clicked.
 */
import type { ElementNotesApi, ElementNoteReceiver, PluginI18nApi } from '../../../shared/plugin-api/renderer';
import type { PickedElement, PointingEvent } from '../shared/pointing.js';
import type { BrowserPorts } from './state.js';

export interface OpenNote {
  readonly picked: PickedElement;
  readonly words: string;
  /** The receiver's id; the first one when he chose none. */
  readonly to: string | null;
  readonly sending: boolean;
  /** What went out last: the same words again are the same note, so that a receiver takes it once. */
  readonly sent: { readonly id: string; readonly words: string } | null;
  /** Counts the attempts; only the latest one says how it ended. */
  readonly attempt: number;
  /** Why it was not taken; empty while nothing went wrong. */
  readonly failure: string;
}

/** A receiver that says nothing for so long: the note is his again. */
const ANSWER_MS = 60_000;

type Receiver = Pick<ElementNoteReceiver, 'id' | 'label'>;

export class PointingStore {
  private readonly on = new Set<string>();
  private readonly notes = new Map<string, OpenNote>();
  private readonly listeners = new Set<() => void>();
  /** Whom he chose last, for the next note. */
  private lastTo: string | null = null;

  constructor(
    private readonly ports: Pick<BrowserPorts, 'point'>,
    private readonly door: Pick<ElementNotesApi, 'receivers' | 'onReceiversChange' | 'send'>,
    private readonly i18n: Pick<PluginI18nApi, 't'>,
  ) {
    door.onReceiversChange(() => this.changed());
  }

  /** Who takes notes now. With nobody there is nothing to point for, and the tab shows no button. */
  receivers(): readonly Receiver[] {
    return this.door.receivers();
  }

  isOn(tabId: string): boolean {
    return this.on.has(tabId);
  }

  note(tabId: string): OpenNote | null {
    return this.notes.get(tabId) ?? null;
  }

  /** Whom the note of a tab goes to: his choice while it is there, else the first. */
  receiverOf(tabId: string): Receiver | null {
    const all = this.receivers();
    const chosen = this.note(tabId)?.to ?? this.lastTo;
    return all.find((one) => one.id === chosen) ?? all[0] ?? null;
  }

  toggle(tabId: string): void {
    this.ports.point({ tabId, on: !this.on.has(tabId) });
  }

  /** The tab went out of sight, or he does something else in it. */
  stop(tabId: string): void {
    if (this.on.has(tabId)) {
      this.ports.point({ tabId, on: false });
    }
  }

  reduce(event: PointingEvent): void {
    if (event.kind === 'picked') {
      this.on.delete(event.tabId);
      this.notes.set(event.tabId, { picked: event.picked, words: '', to: null, sending: false, sent: null, attempt: 0, failure: '' });
    } else if (event.on) {
      this.on.add(event.tabId);
    } else {
      this.on.delete(event.tabId);
    }
    this.changed();
  }

  write(tabId: string, words: string): void {
    this.patch(tabId, { words, failure: '' });
  }

  sendTo(tabId: string, receiverId: string): void {
    this.lastTo = receiverId;
    this.patch(tabId, { to: receiverId, failure: '' });
  }

  /** Not while it is under way: nobody could give his words back then. */
  cancel(tabId: string): void {
    if (this.note(tabId)?.sending === true) {
      this.patch(tabId, { failure: this.i18n.t('browser.note.sending') });
    } else {
      this.close(tabId);
    }
  }

  close(tabId: string): void {
    if (this.notes.delete(tabId)) {
      this.changed();
    }
  }

  /** Gone with their tabs: what belongs to none of `alive`. */
  keepOnly(alive: readonly string[]): void {
    for (const tabId of [...this.on, ...this.notes.keys()]) {
      if (!alive.includes(tabId)) {
        this.on.delete(tabId);
        this.notes.delete(tabId);
      }
    }
  }

  async send(tabId: string): Promise<void> {
    const note = this.note(tabId);
    const receiver = this.receiverOf(tabId);
    if (note === null || receiver === null || note.sending || note.words.trim() === '') {
      return;
    }
    const said = note.words.trim();
    const sent = note.sent?.words === said ? note.sent : { id: crypto.randomUUID(), words: said };
    const attempt = note.attempt + 1;
    this.patch(tabId, { sending: true, sent, attempt, failure: '' });
    const { element, picture } = note.picked;
    const answer = this.door.send(receiver.id, { id: sent.id, words: said, foreign: element, foreignSource: sourceNameOf(element.page.address), picture });
    const late = setTimeout(() => this.ifStill(tabId, note, attempt, () => this.patch(tabId, { sending: false, failure: this.i18n.t('browser.note.no_answer', { receiver: receiver.label }) })), ANSWER_MS);
    const outcome = await answer;
    clearTimeout(late);
    this.ifStill(tabId, note, attempt, () => {
      if (outcome.taken) {
        this.close(tabId);
      } else {
        this.patch(tabId, { sending: false, failure: outcome.reason || this.i18n.t('browser.note.not_taken', { receiver: receiver.label }) });
      }
    });
  }

  /** His words that are not sent yet; the page is not left under them. */
  hasWords(tabId: string): boolean {
    return (this.note(tabId)?.words ?? '').trim() !== '';
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Not when it was closed or sent again meanwhile, another element was picked, or he wrote on since. */
  private ifStill(tabId: string, sent: OpenNote, attempt: number, then: () => void): void {
    const now = this.note(tabId);
    if (now?.picked === sent.picked && now.words === sent.words && now.attempt === attempt) {
      then();
    }
  }

  private patch(tabId: string, change: Partial<OpenNote>): void {
    const note = this.notes.get(tabId);
    if (note !== undefined) {
      this.notes.set(tabId, { ...note, ...change });
      this.changed();
    }
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

/** The page as the owner reads its name in a question about text from others: its host. */
function sourceNameOf(address: string): string {
  try {
    return new URL(address).host || address;
  } catch {
    return address;
  }
}
