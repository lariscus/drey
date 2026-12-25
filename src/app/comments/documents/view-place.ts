import { EditorView } from '@codemirror/view';
import { reviewMarksField, setActiveReviewMark, setReviewMarks, setReviewMarkup, type ReviewMark } from '@markdown-surface/review-marks';
import type { CommentTarget } from '../../../../shared/plugin-api/renderer';
import { occurrenceAt, placeOfPassage } from '../../../../shared/comment-documents';
import type { Listed } from './comment-list';
import { CardSlots, type CommentPlace, type MountCard, type Spot } from './comment-place';

/** A Markdown view that draws one part of a document; quotes are its raw text, found again as a note's are. */
export class ViewPlace implements CommentPlace {
  private readonly atHeading = new CardSlots();
  private readonly top = document.createElement('div');
  private mount: MountCard | null = null;
  private shown = '';

  /** `inText`: whether the cards stand in the text of the surface. */
  constructor(
    readonly element: HTMLElement,
    private readonly view: EditorView,
    private readonly here: { readonly part: string; readonly heading: string },
    private readonly inText: (on: boolean) => void,
  ) {
    this.top.className = 'comment-slots';
    element.prepend(this.top);
  }

  has(part: string): boolean {
    return part === this.here.part;
  }

  show(items: readonly Listed[], marked: string | null, mount: MountCard | null): ReadonlyMap<string, Spot> {
    const text = this.view.state.doc.toString();
    const found = new Map(items.map((item) => [item.id, item.quote === '' ? null : placeOfPassage(text, item)] as const));
    const marks = items.flatMap(({ id, settled }): ReviewMark[] => {
      const at = found.get(id);
      return at?.from === undefined || at.to === undefined ? [] : [{ id, from: at.from, to: at.to, kind: 'comment', settled }];
    });
    this.draw(marks.sort((a, b) => a.from - b.from), marked, mount);
    const apart = new Set(items.filter(({ id }) => !marks.some((mark) => mark.id === id)).map(({ id }) => id));
    this.atHeading.keep(mount === null ? new Set() : apart);
    if (mount !== null) {
      apart.forEach((id) => this.atHeading.put(id, mount, (host) => this.top.append(host), (host) => this.top.contains(host)));
    }
    const top = this.element.getBoundingClientRect().top;
    return new Map(items.map(({ id, quote }) => {
      const from = found.get(id)?.from;
      return [id, { top: from === undefined ? top : this.topOf(from), isLost: quote !== '' && from === undefined }];
    }));
  }

  /** The surface asks for the card under a passage (`review-inline.ts`). */
  mountCard(host: HTMLElement, id: string | null): () => void {
    return id === null || this.mount === null ? () => undefined : this.mount(host, id);
  }

  selected(): CommentTarget | null {
    const { main } = this.view.state.selection;
    const words = this.view.state.sliceDoc(main.from, main.to);
    const quote = words.trim();
    const from = main.from + words.length - words.trimStart().length;
    return quote === '' ? null : { ...this.here, quote, ...occurrenceAt(this.view.state.doc.toString(), quote, from) };
  }

  reveal(id: string): void {
    const mark = this.view.state.field(reviewMarksField, false)?.marks.find((one) => one.id === id);
    if (mark === undefined) {
      this.element.scrollIntoView?.({ block: 'nearest' });
    } else {
      this.view.dispatch({ effects: EditorView.scrollIntoView(mark.from, { y: 'center' }) });
    }
  }

  private draw(marks: readonly ReviewMark[], marked: string | null, mount: MountCard | null): void {
    if ((this.mount === null) !== (mount === null)) {
      this.inText(mount !== null);
    }
    this.mount = mount;
    // Typing moves the marks with the text, so what the view holds counts, not what was put in last.
    const now = JSON.stringify([this.view.state.field(reviewMarksField, false)?.marks ?? [], marked]);
    if (now === this.shown && now === JSON.stringify([marks, marked])) {
      return;
    }
    this.view.dispatch({ effects: [setReviewMarks.of(marks), setActiveReviewMark.of(marked), setReviewMarkup.of('all')] });
    this.shown = JSON.stringify([marks, marked]);
  }

  private topOf(from: number): number {
    return this.view.coordsAtPos(from)?.top ?? this.view.documentTop + this.view.lineBlockAt(from).top;
  }
}
