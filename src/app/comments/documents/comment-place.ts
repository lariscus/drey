import type { CommentTarget } from '../../../../shared/plugin-api/renderer';
import type { Listed } from './comment-list';

/** Where a card belongs: its top in the window, and whether the passage itself is gone. */
export interface Spot {
  readonly top: number;
  readonly isLost: boolean;
}

/** Draws the card of `id` into `host`; answers with its dispose. */
export type MountCard = (host: HTMLElement, id: string) => () => void;

/** One of the things on the page whose text takes comments. */
export interface CommentPlace {
  readonly element: HTMLElement;
  has(part: string): boolean;
  /**
   * Marks the passages of `items`, which are all in its parts, and says where they stand. `mount`: the cards stand in
   * the text, each under its passage; `null`: beside it.
   */
  show(items: readonly Listed[], marked: string | null, mount: MountCard | null): ReadonlyMap<string, Spot>;
  /** What is selected in it now. */
  selected(): CommentTarget | null;
  reveal(id: string): void;
}

/** The cards that stand in the text. A card keeps its element, and the caret in it, while the text around it is drawn anew. */
export class CardSlots {
  private readonly slots = new Map<string, { readonly host: HTMLElement; readonly dispose: () => void }>();

  /** Puts the card of `id` where `into` says, unless it stands there. */
  put(id: string, mount: MountCard, into: (host: HTMLElement) => void, stands: (host: HTMLElement) => boolean): void {
    let slot = this.slots.get(id);
    if (slot === undefined) {
      const host = document.createElement('div');
      host.dataset['commentSlot'] = id;
      into(host);
      slot = { host, dispose: mount(host, id) };
      this.slots.set(id, slot);
      return;
    }
    const { host } = slot;
    if (host.isConnected && stands(host)) {
      return;
    }
    const giveBack = caretIn(host);
    into(host);
    giveBack();
  }

  keep(ids: ReadonlySet<string>): void {
    for (const [id, { host, dispose }] of this.slots) {
      if (!ids.has(id)) {
        dispose();
        host.remove();
        this.slots.delete(id);
      }
    }
  }
}

/** Moving an element takes the focus from the field in it. */
function caretIn(host: HTMLElement): () => void {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement) || !host.contains(field)) {
    return () => undefined;
  }
  const { selectionStart, selectionEnd } = field;
  return () => {
    field.focus({ preventScroll: true });
    field.setSelectionRange(selectionStart, selectionEnd);
  };
}
