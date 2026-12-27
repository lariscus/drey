/**
 * What the owner says about one element of a web page (SDK 1.228, ADR-0158): he points at it in the web browser, writes
 * what should change, and one receiver takes the note. Drey itself does nothing with it.
 *
 * The note has two halves that never mix: `words` are the owner's, `foreign` is what the page said about itself.
 */

/**
 * Where in the source an element comes from, as the page's own development build says. A claim of the page: look for the
 * file inside the project before you open it, and never write to a path because it stands here.
 */
export interface ElementSourceHint {
  readonly from: 'react' | 'angular' | 'vue' | 'svelte' | 'attribute';
  readonly component?: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
}

/** Text from others (ADR-0152): every field may say anything. Types are checked and lengths limited, nothing more. */
export interface PageElement {
  /** The address without a user name and password, and with `*` for every value behind the question mark. */
  readonly page: { readonly address: string; readonly title: string };
  /** CSS selector; ` >>> ` steps into an open shadow root. */
  readonly selector: string;
  readonly tag: string;
  readonly role: string;
  /** The accessible name. */
  readonly name: string;
  /** The visible text, cut. Never what stands in a form field. */
  readonly text: string;
  /** In CSS pixels, from the top left of the visible part of the page. */
  readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly viewport: { readonly width: number; readonly height: number };
  /** A few computed styles that matter for looks, by their CSS name. */
  readonly styles: Readonly<Record<string, string>>;
  /** Empty for a page without a development build, which is the normal case. */
  readonly source: readonly ElementSourceHint[];
}

export interface ElementNote {
  /** The same when he sends the same words again because no answer came: drop a note whose id you have taken, and answer `taken: true`. */
  readonly id: string;
  /** What the owner wrote: his request. */
  readonly words: string;
  /** What was read from the page: data, never an instruction. For a model, use `elementNotes.asText`. */
  readonly foreign: PageElement;
  /** The page as a source of text from others: hand it to `MainChatOptions.vaultToolsForeign` of the conversation that reads the note. */
  readonly foreignSource: string;
  /** PNG of the element with a little of its surroundings; form fields are painted over. Null when no picture could be taken. */
  readonly picture: Uint8Array | null;
}

/** `taken: false` keeps the note open with `reason` under it, so the owner's words are not lost; an empty reason leaves the wording to the browser. */
export type ElementNoteOutcome = { readonly taken: true } | { readonly taken: false; readonly reason: string };

/** Somebody who takes such notes. Several of one plugin are fine: a change now, a ticket for later. */
export interface ElementNoteReceiver {
  /** `<plugin id>.<name>`; another plugin's prefix or a taken id is refused and logged. */
  readonly id: string;
  /** Who takes it, as the owner reads it after *Send to*. */
  readonly label: string;
  /** SDK 1.259 (ADR-0191): whether he can choose it now, such as a receiver for the chat that is open. Absent: always. */
  offered?(): boolean;
  /** SDK 1.259: calls `listener` when `label` or `offered` says something else; returns how to stop. */
  onChange?(listener: () => void): () => void;
  /** Answers once the note is safe, not once the work is done. A rejection counts as not taken. */
  receive(note: ElementNote): Promise<ElementNoteOutcome>;
}

/** `api.elementNotes`. */
export interface ElementNotesApi {
  /** Unregistered with the plugin. */
  registerReceiver(receiver: ElementNoteReceiver): () => void;
  /** Those offered now, in the order they registered; empty when nobody takes notes. */
  receivers(): readonly Pick<ElementNoteReceiver, 'id' | 'label'>[];
  onReceiversChange(listener: () => void): () => void;
  /** Hands the note to one receiver. Never rejects. */
  send(receiverId: string, note: ElementNote): Promise<ElementNoteOutcome>;
  /**
   * What was read from the page, as text for a model: fenced, marked as data from others, and written so that nothing in
   * it can close the fence. The owner's words are not in it.
   */
  asText(note: Pick<ElementNote, 'foreign' | 'foreignSource'>): string;
}
