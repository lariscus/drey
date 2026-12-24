/**
 * One lane of a board: its head (title, count, filter, sort, `+`, fold), the filter field under the head, the cards
 * and the strip it folds to. The lane's elements stay while its id stays, so the filter field keeps its caret and the
 * cards their scroll position over an `update`; the cards are drawn anew.
 */
import type { BoardCard, BoardLane, BoardOptions } from '../../../shared/plugin-api/board';
import { filterCards, filterWords, headCount, sortCards, sortShown } from './board-cards';
import { el, iconButton, type BoardSurfaceDeps } from './board-deps';
import { openSortMenu } from './board-sort-menu';
import type { BoardViewState } from './board-view-state';

export interface LaneContext<T extends BoardCard> {
  readonly deps: BoardSurfaceDeps;
  readonly options: BoardOptions<T>;
  readonly view: BoardViewState;
  /** The whole board draws again (a fold changed the lanes' widths). */
  relayout(): void;
}

export class LaneView<T extends BoardCard> {
  readonly section = el('section', 'bs-lane');
  readonly strip = el('button', 'bs-strip');
  private readonly head = el('div', 'bs-lane-head');
  private readonly field = el('div', 'bs-lane-filter');
  private readonly input = el('input', 'bs-filter-input');
  private readonly cards = el('div', 'bs-lane-cards');
  private spec: BoardLane<T>;
  private closeMenu: (() => void) | null = null;

  constructor(
    private readonly ctx: LaneContext<T>,
    spec: BoardLane<T>,
  ) {
    this.spec = spec;
    this.section.dataset['lane'] = spec.id;
    this.strip.type = 'button';
    this.strip.dataset['lane'] = spec.id;
    this.strip.setAttribute('aria-expanded', 'false');
    this.strip.addEventListener('click', () => this.setFolded(false));
    this.input.type = 'text';
    this.input.value = this.memory.filters.get(spec.id) ?? '';
    this.input.addEventListener('input', () => this.filterChanged());
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.toggleFilter(false);
      }
    });
    this.field.append(this.input);
    this.cards.addEventListener('scroll', () => this.memory.scroll.set(this.spec.id, this.cards.scrollTop));
    this.section.append(this.head, this.field, this.cards);
  }

  private get memory(): BoardSurfaceDeps['memory'] {
    return this.ctx.deps.memory;
  }

  get folded(): boolean {
    return this.ctx.view.isFolded(this.spec.id, this.spec.foldedWhenEmpty !== false && this.spec.cards.length === 0);
  }

  /** The element the board shows for the lane: the open lane or its strip. */
  get node(): HTMLElement {
    return this.folded ? this.strip : this.section;
  }

  update(spec: BoardLane<T>): void {
    this.spec = spec;
    if (this.folded) {
      this.drawStrip();
      return;
    }
    this.drawHead();
    this.drawField();
    this.drawCards();
  }

  /** Puts the cards back where the owner left them scrolled (after the lane was mounted again). */
  restoreScroll(): void {
    const top = this.memory.scroll.get(this.spec.id);
    if (top !== undefined && !this.folded) {
      this.cards.scrollTop = top;
    }
  }

  dispose(): void {
    this.closeMenu?.();
  }

  private get filterText(): string {
    return this.memory.filters.get(this.spec.id) ?? '';
  }

  private get filterOpen(): boolean {
    return this.memory.filterOpen.has(this.spec.id);
  }

  private setFolded(folded: boolean): void {
    this.closeMenu?.();
    this.ctx.view.setFolded(this.spec.id, folded);
    this.ctx.relayout();
  }

  private drawStrip(): void {
    const t = this.ctx.deps.t;
    const raw = headCount(this.spec, this.spec.cards, false, () => '');
    // An empty lane's strip carries no count (req-872).
    const count = this.spec.cards.length === 0 ? '' : raw;
    const label = t('board.expand', { lane: this.spec.name });
    this.strip.title = label;
    this.strip.setAttribute('aria-label', count === '' ? label : `${label}, ${count}`);
    this.strip.replaceChildren(this.ctx.deps.icon('chevron-right', 16), el('span', 'bs-strip-name', this.spec.name));
    if (count !== '') {
      this.strip.append(el('span', 'bs-strip-count', count));
    }
  }

  private drawHead(): void {
    const { t } = this.ctx.deps;
    const name = this.spec.name;
    const filtering = filterWords(this.filterText).length > 0;
    const shown = filterCards(this.spec.cards, this.filterText);
    const count = headCount(this.spec, shown, filtering, (n, m) => t('board.count_of', { n, m }));
    const parts: Element[] = [el('span', 'bs-lane-title', name), el('span', 'bs-lane-count', count)];
    const filter = iconButton(this.ctx.deps, 'search', t('board.filter'), t('board.filter_lane', { lane: name }));
    filter.setAttribute('aria-pressed', String(this.filterOpen || filtering));
    filter.addEventListener('click', () => this.toggleFilter(!this.filterOpen));
    parts.push(filter);
    if ((this.spec.sorts ?? []).length > 0) {
      parts.push(this.sortButton());
    }
    const add = this.spec.add;
    if (add !== undefined && this.ctx.options.onAdd !== undefined) {
      const plus = iconButton(this.ctx.deps, 'plus', add.label, add.label);
      plus.addEventListener('click', () => this.ctx.options.onAdd?.(this.spec.id));
      parts.push(plus);
    }
    const fold = iconButton(this.ctx.deps, 'chevron-left', t('board.collapse_short'), t('board.collapse', { lane: name }));
    fold.setAttribute('aria-expanded', 'true');
    fold.addEventListener('click', () => this.setFolded(true));
    parts.push(fold);
    this.head.replaceChildren(...parts);
  }

  private sortButton(): HTMLButtonElement {
    const { t } = this.ctx.deps;
    const button = iconButton(this.ctx.deps, 'arrow-up-down', t('board.sort'), t('board.sort_lane', { lane: this.spec.name }));
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', String(this.closeMenu !== null));
    button.addEventListener('click', () => {
      if (this.closeMenu !== null) {
        this.closeMenu();
        return;
      }
      button.setAttribute('aria-expanded', 'true');
      this.closeMenu = openSortMenu(this.ctx.deps, {
        lane: this.section,
        button,
        laneName: this.spec.name,
        sorts: this.spec.sorts ?? [],
        shown: sortShown(this.spec, this.ctx.view.sortOf(this.spec.id))?.id ?? null,
        pick: (sort) => this.pickSort(sort),
        closed: () => {
          this.closeMenu = null;
          button.setAttribute('aria-expanded', 'false');
        },
      });
    });
    return button;
  }

  private pickSort(sort: string): void {
    this.ctx.view.setSort(this.spec.id, sort);
    this.drawCards();
    this.ctx.options.onSort?.(this.spec.id, sort);
  }

  private toggleFilter(open: boolean): void {
    if (open) {
      this.memory.filterOpen.add(this.spec.id);
    } else {
      this.memory.filterOpen.delete(this.spec.id);
      if (this.filterText !== '') {
        this.input.value = '';
        this.filterChanged();
      }
    }
    this.drawHead();
    this.drawField();
    if (open) {
      this.input.focus();
    }
  }

  private filterChanged(): void {
    this.memory.filters.set(this.spec.id, this.input.value);
    this.drawHead();
    this.drawCards();
    this.ctx.options.onFilter?.(this.spec.id, this.input.value);
  }

  private drawField(): void {
    this.field.hidden = !this.filterOpen && this.filterText === '';
    this.input.setAttribute('aria-label', this.ctx.deps.t('board.filter_field', { lane: this.spec.name }));
    if (this.input.value !== this.filterText) {
      this.input.value = this.filterText;
    }
  }

  private drawCards(): void {
    const sort = sortShown(this.spec, this.ctx.view.sortOf(this.spec.id));
    const shown = sortCards(filterCards(this.spec.cards, this.filterText), sort);
    this.section.dataset['reorder'] = String(this.spec.reorder === true && sort?.compare === undefined);
    const nodes: HTMLElement[] = shown.map((card) => this.cardNode(card));
    if (this.spec.cards.length === 0 && this.spec.empty !== undefined) {
      nodes.push(el('div', 'bs-lane-empty', this.spec.empty));
    } else if (shown.length === 0 && this.spec.cards.length > 0) {
      nodes.push(el('div', 'bs-lane-empty', this.ctx.deps.t('board.filter_none')));
    }
    nodes.push(...(this.spec.tail ?? []));
    const top = this.cards.scrollTop;
    this.cards.replaceChildren(...nodes);
    this.cards.scrollTop = top;
  }

  private cardNode(card: T): HTMLElement {
    const look = card.look ?? 'card';
    const node = this.ctx.options.renderCard(card, this.spec.id);
    node.classList.add(look === 'card' ? 'bs-card' : look === 'frame' ? 'bs-frame' : 'bs-plain');
    node.dataset['key'] = card.key;
    const drag = card.drag;
    if (drag !== undefined) {
      node.draggable = true;
      node.dataset['lanes'] = (drag.lanes ?? []).join(' ');
      if (drag.group !== undefined) {
        node.dataset['group'] = drag.group;
      }
    }
    const open = this.ctx.options.onOpen;
    if (open !== undefined) {
      node.addEventListener('click', (event) => {
        if (!(event.target instanceof Element) || event.target.closest('button,a,input') === null) {
          open(card, this.spec.id);
        }
      });
    }
    return node;
  }
}
