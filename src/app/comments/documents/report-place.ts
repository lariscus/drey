import type { CommentedPart, CommentPort } from '@cards/change-report';
import { drawnText, markWords, unmark, wordsIn } from '@cards/drawn-text';
import type { CommentTarget } from '../../../../shared/plugin-api/renderer';
import { occurrenceAt, placeOfPassage } from '../../../../shared/comment-documents';
import type { Listed } from './comment-list';
import { CardSlots, type CommentPlace, type MountCard, type Spot } from './comment-place';

/** What is one passage of the report: its card stands below the whole of it. */
const PASSAGE = '.cr-entry, .cr-table, .cr-item, .cr-heading, .cr-written, p, pre, blockquote';

type Words = Pick<CommentTarget, 'quote' | 'occurrence'>;

/** The report of a planned change, or one of its pages: quotes are the words as they are drawn. */
export class ReportPlace implements CommentPlace, CommentPort {
  private parts: readonly CommentedPart[] = [];
  private marks = new Map<string, readonly HTMLElement[]>();
  private readonly slots = new CardSlots();
  private shown = '';
  /** What the report is drawn into; known only once it is drawn. */
  element = document.createElement('div') as HTMLElement;

  constructor(
    readonly part: string,
    /** Something moved: the cards are to be placed again. */
    readonly moved: () => void,
    private readonly begin: (target: CommentTarget) => void,
  ) {}

  drawn(parts: readonly CommentedPart[]): void {
    this.parts = parts;
    this.marks = new Map();
    this.shown = '';
    this.moved();
  }

  start(part: string, passage: HTMLElement): void {
    const at = this.parts.find((one) => one.part === part);
    if (at !== undefined) {
      const whole = document.createRange();
      whole.selectNodeContents(passage);
      const words = this.selectedIn(at, passage) ?? this.wordsOf(at, whole) ?? { quote: drawnText(passage).text.trim() };
      this.begin({ part, heading: at.heading, ...words });
    }
  }

  has(part: string): boolean {
    return this.parts.some((one) => one.part === part);
  }

  show(items: readonly Listed[], marked: string | null, mount: MountCard | null): ReadonlyMap<string, Spot> {
    const now = JSON.stringify([items, this.parts.map(({ isOpen }) => isOpen)]);
    if (now !== this.shown) {
      unmark([...this.marks.values()].flat());
      this.marks = new Map(items.map((item) => [item.id, this.mark(item)]));
      this.shown = now;
    }
    this.marks.forEach((own, id) => own.forEach((mark) => mark.classList.toggle('is-active', id === marked)));
    this.slots.keep(mount === null ? new Set() : new Set(items.map(({ id }) => id)));
    if (mount !== null) {
      items.forEach((item) => this.putCard(item, mount));
    }
    return new Map(items.map((item) => [item.id, this.spotOf(item)]));
  }

  selected(): CommentTarget | null {
    for (const at of this.parts) {
      const words = this.selectedIn(at, at.body);
      if (words !== null) {
        return { part: at.part, heading: at.heading, ...words };
      }
    }
    return null;
  }

  reveal(id: string): void {
    this.marks.get(id)?.[0]?.scrollIntoView?.({ block: 'center' });
  }

  /** What is selected of `passage`; null: nothing. */
  private selectedIn(at: CommentedPart, passage: HTMLElement): Words | null {
    const selection = getSelection();
    if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
      return null;
    }
    const range = selection.getRangeAt(0).cloneRange();
    if (!range.intersectsNode(passage)) {
      return null;
    }
    // Only what lies in the passage: the selection may begin before it or go on after it.
    const whole = document.createRange();
    whole.selectNodeContents(passage);
    if (range.compareBoundaryPoints(Range.START_TO_START, whole) < 0) {
      range.setStart(whole.startContainer, whole.startOffset);
    }
    if (range.compareBoundaryPoints(Range.END_TO_END, whole) > 0) {
      range.setEnd(whole.endContainer, whole.endOffset);
    }
    return this.wordsOf(at, range);
  }

  /** The words of `range` as the part has them, which is what they are found in again. */
  private wordsOf({ body }: CommentedPart, range: Range): Words | null {
    const drawn = drawnText(body);
    const { quote, from } = wordsIn(drawn, range);
    return quote === '' ? null : { quote, ...occurrenceAt(drawn.text, quote, from) };
  }

  private mark(item: Listed): readonly HTMLElement[] {
    const { id, part, quote, settled } = item;
    const at = this.parts.find((one) => one.part === part);
    if (at === undefined || !at.isOpen || quote === '' || settled) {
      return [];
    }
    const words = drawnText(at.body);
    const { from, to } = placeOfPassage(words.text, item);
    return from === undefined || to === undefined ? [] : markWords(words, from, to, id, '');
  }

  private spotOf({ id, part, quote, settled }: Listed): Spot {
    const at = this.parts.find((one) => one.part === part)!;
    // Words in a part that is folded or shown as it reads afterwards take no room: then the heading counts.
    const rect = this.marks.get(id)?.map((mark) => mark.getBoundingClientRect()).find(({ height }) => height > 0);
    const isLost = at.isOpen && quote !== '' && !settled && (this.marks.get(id) ?? []).length === 0;
    return { top: (rect ?? at.head.getBoundingClientRect()).top, isLost };
  }

  private putCard({ id, part }: Listed, mount: MountCard): void {
    const at = this.parts.find((one) => one.part === part)!;
    const passage = this.marks.get(id)?.at(-1)?.closest(PASSAGE) ?? null;
    const before = passage !== null && at.body.contains(passage) ? passage : null;
    const into = (host: HTMLElement): void => {
      if (before !== null) {
        before.after(host);
      } else if (at.isOpen) {
        at.body.prepend(host);
      } else {
        at.head.after(host);
      }
    };
    // Several cards under one passage follow each other in any order: it is enough that this one is in the right group.
    const stands = (host: HTMLElement): boolean => {
      let above = host.previousElementSibling;
      while (above instanceof HTMLElement && above.dataset['commentSlot'] !== undefined) {
        above = above.previousElementSibling;
      }
      return before !== null ? above === before : at.isOpen ? host.parentElement === at.body && above === null : above === at.head;
    };
    this.slots.put(id, mount, into, stands);
  }
}
