import { type EffectRef, type Injector, afterNextRender, effect } from '@angular/core';
import { mountReviewInlineCard } from '../review-inline-cards';
import { mountReviewLane } from '../review-lane';
import { LIST_KEY, type DocumentCommentList, type Listed } from './comment-list';
import { CardSlots, type CommentPlace, type MountCard, type Spot } from './comment-place';
import { HeldCaret } from './held-caret';

/** Narrower, the cards stand in the text: the lane takes 288 px, and what is read keeps 560. */
const LANE_FROM_PX = 848;

/**
 * The page of a plugin's document with its cards (ADR-0163): the content on the left, whatever draws it, and one lane
 * for all of it. Each {@link CommentPlace} marks its passages and says where they stand.
 */
export class CommentPage {
  readonly element = document.createElement('div');
  private readonly body = document.createElement('div');
  private readonly top = document.createElement('div');
  private readonly aside = document.createElement('div');
  private readonly ticks = document.createElement('div');
  private readonly places = new Set<CommentPlace>();
  private readonly atTop = new CardSlots();
  private readonly cards = document.createElement('div');
  /** Only while the cards stand beside the text: a card is drawn once. */
  private lane: ReturnType<typeof mountReviewLane> | null = null;
  private readonly watch: EffectRef;
  private readonly observer: ResizeObserver | null;
  private frame: number | null = null;
  private layout = '';
  private readonly caret: HeldCaret;
  private isDisposed = false;
  private readonly mountCard: MountCard = (host, id) => mountReviewInlineCard(this.injector, host, id, null, () => LIST_KEY);
  private readonly onScroll = (): void => this.schedule();

  constructor(
    private readonly list: DocumentCommentList,
    /** Hands the cards the list (`CARD_COMMENTS`). */
    private readonly injector: Injector,
  ) {
    this.element.className = 'comment-page';
    this.body.className = 'comment-page-body';
    this.top.className = 'comment-slots';
    this.aside.className = 'comment-page-lane';
    this.ticks.className = 'comment-page-ticks';
    this.body.append(this.top);
    this.element.append(this.body, this.aside);
    this.cards.className = 'comment-page-cards';
    this.aside.append(this.ticks, this.cards);
    // A tick is a click on the card; so is a mark of the report. A Markdown view tells of its own.
    this.element.addEventListener('mousedown', (event) => this.onDown(event));
    this.element.addEventListener('scroll', this.onScroll, true);
    this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(this.onScroll);
    this.observer?.observe(this.element);
    this.observer?.observe(this.body);
    this.observer?.observe(this.cards);
    this.caret = new HeldCaret(this.element, (id) => list.isTyping(id));
    list.bring = (id) => this.placeOf(id)?.reveal(id);
    this.watch = effect(
      () => {
        list.listed();
        list.marked();
        this.schedule();
      },
      { injector, manualCleanup: true },
    );
  }

  show(content: HTMLElement): void {
    this.body.replaceChildren(this.top, content);
    this.schedule();
  }

  /** Takes a place in; answers with the way out. */
  add(place: CommentPlace): () => void {
    this.places.add(place);
    this.schedule();
    return () => {
      place.show([], null, null);
      this.places.delete(place);
      this.schedule();
    };
  }

  /** The place the user's selection is in. */
  placeAt(node: Node | null): CommentPlace | null {
    return node === null ? null : ([...this.places].find(({ element }) => element.contains(node)) ?? null);
  }

  /** What is drawn may leave after the page itself: then nothing is placed any more. */
  schedule(): void {
    if (this.isDisposed) {
      return;
    }
    this.frame ??= requestAnimationFrame(() => {
      this.frame = null;
      this.arrange();
    });
  }

  dispose(): void {
    this.isDisposed = true;
    this.caret.dispose();
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
    }
    this.watch.destroy();
    this.observer?.disconnect();
    this.places.forEach((place) => place.show([], null, null));
    this.atTop.keep(new Set());
    this.lane?.dispose();
    this.element.remove();
  }

  /** Marks the passages and puts every card beside or under its own. */
  arrange(): void {
    const items = this.list.listed();
    const isBeside = this.element.clientWidth >= LANE_FROM_PX;
    this.element.classList.toggle('has-lane', isBeside && items.length > 0);
    this.stand(isBeside && items.length > 0);
    const spots = this.spotsOf(items, isBeside ? null : this.mountCard);
    this.list.setLost(new Set([...spots].filter(([, spot]) => spot.isLost).map(([id]) => id)));
    const from = this.aside.getBoundingClientRect().top;
    const tops = isBeside ? items.map(({ id }) => ({ id, top: Math.round((spots.get(id)?.top ?? from) - from) })) : [];
    const now = JSON.stringify(tops);
    if (now !== this.layout) {
      this.layout = now;
      this.lane?.setLayout({ items: tops });
      this.ticks.replaceChildren(...tops.map(({ id, top }) => tickOf(id, top)));
    }
    this.makeRoom();
    this.caret.giveBack();
    if (this.caret.isLost()) {
      // A card in the lane is drawn with the next change detection.
      afterNextRender(() => this.caret.giveBack(), { injector: this.injector });
    }
  }

  private stand(isBeside: boolean): void {
    if (isBeside === (this.lane !== null)) {
      return;
    }
    this.lane?.dispose();
    this.lane = isBeside ? mountReviewLane(this.injector, this.cards, null, () => LIST_KEY) : null;
    this.layout = '';
  }

  private spotsOf(items: readonly Listed[], mount: MountCard | null): ReadonlyMap<string, Spot> {
    const spots = new Map<string, Spot>();
    const left = new Set(items);
    for (const place of this.places) {
      const own = [...left].filter(({ part }) => part !== '' && place.has(part));
      own.forEach((item) => left.delete(item));
      place.show(own, this.list.marked(), mount).forEach((spot, id) => spots.set(id, spot));
    }
    // On the whole document, or on a part that is not on the page any more.
    const top = this.body.getBoundingClientRect().top;
    left.forEach(({ id, part }) => spots.set(id, { top, isLost: part !== '' }));
    this.atTop.keep(new Set(mount === null ? [] : [...left].map(({ id }) => id)));
    if (mount !== null) {
      left.forEach(({ id }) => this.atTop.put(id, mount, (host) => this.top.append(host), (host) => this.top.contains(host)));
    }
    return spots;
  }

  /** The cards are placed freely, so the page has to be told how far down they go: what follows it stays below them. */
  private makeRoom(): void {
    const bottoms = [...this.aside.querySelectorAll<HTMLElement>('app-review-card')].map((card) => Number.parseFloat(card.style.top) + card.offsetHeight);
    const room = `${Math.ceil(Math.max(0, ...bottoms.filter(Number.isFinite)))}px`;
    if (this.element.style.minHeight !== room) {
      this.element.style.minHeight = room;
    }
  }

  private placeOf(id: string): CommentPlace | null {
    const part = this.list.listed().find((one) => one.id === id)?.part;
    return part === undefined ? null : ([...this.places].find((place) => place.has(part)) ?? null);
  }

  private onDown(event: MouseEvent): void {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-review-id]') : null;
    if (target !== null) {
      this.list.activate(target.dataset['reviewId'] ?? null);
    }
  }
}

function tickOf(id: string, top: number): HTMLElement {
  const tick = document.createElement('i');
  tick.dataset['reviewId'] = id;
  tick.style.top = `${top + 3}px`;
  return tick;
}
