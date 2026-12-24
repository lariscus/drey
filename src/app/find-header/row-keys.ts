/**
 * The list under a find header as one Tab stop. Its rows are the buttons marked `data-find-row`; a row's further controls
 * (Replace in a group's head, a task's checkbox) are marked `data-find-part` and stand in the same `[data-find-line]`.
 * Up and Down go from row to row, Right opens a folded head or goes on to the parts of the line, Left comes back, folds,
 * or goes from a hit to its head. Up from the first row and Escape return to the field.
 */
const ROW = '[data-find-row]';
const PART = '[data-find-part]';

export class RowKeys {
  private readonly observer: MutationObserver;

  constructor(
    private readonly list: HTMLElement,
    private readonly toField: () => void,
  ) {
    list.addEventListener('keydown', (event) => this.onKey(event));
    list.addEventListener('focusin', (event) => this.takeStop(event.target as HTMLElement));
    this.observer = new MutationObserver(() => this.oneStop());
    this.observer.observe(list, { childList: true, subtree: true });
    this.oneStop();
  }

  dispose(): void {
    this.observer.disconnect();
  }

  /** Goes to the first row; false when there is none. */
  enter(): boolean {
    const first = this.rows()[0];
    first?.focus();
    return first !== undefined;
  }

  private rows(): HTMLElement[] {
    return [...this.list.querySelectorAll<HTMLElement>(ROW)].filter((row) => row.closest('[hidden]') === null);
  }

  /** Exactly one control of the list takes Tab: the one that has the focus or had it, else the first row. */
  private oneStop(): void {
    const stops = [...this.list.querySelectorAll<HTMLElement>(`${ROW}, ${PART}`)];
    const shown = stops.filter((stop) => stop.closest('[hidden]') === null);
    const current = shown.find((stop) => stop === document.activeElement) ?? shown.find((stop) => stop.dataset['stop'] !== undefined) ?? shown[0];
    for (const stop of stops) {
      stop.tabIndex = stop === current ? 0 : -1;
    }
  }

  private takeStop(target: HTMLElement): void {
    const stop = target.closest<HTMLElement>(`${ROW}, ${PART}`);
    if (stop === null) {
      return;
    }
    for (const old of this.list.querySelectorAll<HTMLElement>('[data-stop]')) {
      delete old.dataset['stop'];
    }
    stop.dataset['stop'] = '';
    this.oneStop();
  }

  private onKey(event: KeyboardEvent): void {
    const from = (event.target as HTMLElement).closest<HTMLElement>(`${ROW}, ${PART}`);
    if (from === null || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const moves: Record<string, () => void> = {
      ArrowDown: () => this.step(from, 1),
      ArrowUp: () => this.step(from, -1),
      Home: () => this.rows()[0]?.focus(),
      End: () => this.rows().at(-1)?.focus(),
      ArrowRight: () => this.right(from),
      ArrowLeft: () => this.left(from),
      Escape: () => this.toField(),
    };
    const move = moves[event.key];
    if (move !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      move();
    }
  }

  private step(from: HTMLElement, by: 1 | -1): void {
    const rows = this.rows();
    const at = rows.indexOf(rowOf(from));
    if (by === -1 && at <= 0) {
      this.toField();
      return;
    }
    rows[Math.min(at + by, rows.length - 1)]?.focus();
  }

  private right(from: HTMLElement): void {
    if (from.getAttribute('aria-expanded') === 'false') {
      from.click();
      return;
    }
    const line = [...(from.closest('[data-find-line]')?.querySelectorAll<HTMLElement>(`${ROW}, ${PART}`) ?? [])];
    const parts = line.filter((control) => control.matches(PART));
    parts[from.matches(PART) ? parts.indexOf(from) + 1 : 0]?.focus();
  }

  private left(from: HTMLElement): void {
    if (from.matches(PART)) {
      const parts = [...(from.closest('[data-find-line]')?.querySelectorAll<HTMLElement>(PART) ?? [])];
      (parts[parts.indexOf(from) - 1] ?? rowOf(from)).focus();
    } else if (from.getAttribute('aria-expanded') === 'true') {
      from.click();
    } else if (!from.hasAttribute('aria-expanded')) {
      from.closest('.find-group')?.querySelector<HTMLElement>(`${ROW}[aria-expanded]`)?.focus();
    }
  }
}

function rowOf(control: HTMLElement): HTMLElement {
  return control.matches(ROW) ? control : (control.closest('[data-find-line]')?.querySelector<HTMLElement>(ROW) ?? control);
}
