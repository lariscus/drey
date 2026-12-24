import type { CaptureTag } from '../../../shared/ipc/quick-capture';
import { tagChipColors } from '../../../shared/tag-style';
import { suggestTags, takeTag, tagTokenAt, type TagToken } from '../../../shared/tag-suggest';
import { textBox } from './token-box';

/** Between the line and the list, and between the list and the window's edge. */
const GAP = 4;
/** A list that appears by itself, because the tags came late, leaves Enter and Tab to the text this long. */
const UNSEEN_MS = 150;

/**
 * The tag suggestions under the slip's field. The focus never leaves the field: arrows move the marked row, Enter and
 * Tab take it, Escape closes the list and nothing else. It opens by typing only; moving the caret closes it. With the
 * list closed it touches no key.
 */
export class TagList {
  private tags: readonly CaptureTag[] = [];
  private token: TagToken | null = null;
  private rows: CaptureTag[] = [];
  private marked = 0;
  /** Where the last typing left the caret; null when the last thing done was not typing. */
  private typedAt: number | null = null;
  private quietUntil = 0;

  constructor(
    private readonly field: HTMLTextAreaElement,
    private readonly list: HTMLElement,
  ) {
    field.addEventListener('input', () => {
      this.typedAt = field.selectionEnd;
      this.offer();
    });
    field.addEventListener('keydown', (event) => this.key(event));
    field.addEventListener('blur', () => this.close());
    field.addEventListener('scroll', () => this.place());
    document.addEventListener('selectionchange', () => {
      if (this.typedAt !== null && (field.selectionStart !== this.typedAt || field.selectionEnd !== this.typedAt)) {
        this.close();
      }
    });
    // A press on a row must not take the focus out of the field.
    list.addEventListener('mousedown', (event) => {
      if (event.target !== list) {
        event.preventDefault();
      }
    });
  }

  /** The vocabulary arrived: what was typed meanwhile gets its list. */
  know(tags: readonly CaptureTag[]): void {
    this.tags = tags;
    if (this.typedAt !== null) {
      const wasClosed = this.list.hidden;
      this.offer();
      if (wasClosed && !this.list.hidden) {
        this.quietUntil = performance.now() + UNSEEN_MS;
      }
    }
  }

  close(): void {
    this.typedAt = null;
    this.shut();
  }

  private offer(): void {
    const { value, selectionStart, selectionEnd } = this.field;
    this.token = selectionStart === selectionEnd ? tagTokenAt(value, selectionEnd) : null;
    this.rows = this.token === null ? [] : suggestTags(this.tags, this.token.query);
    if (this.rows.length === 0) {
      this.shut();
      return;
    }
    this.marked = 0;
    this.list.replaceChildren(...this.rows.map((entry, index) => this.row(entry, index)));
    this.list.hidden = false;
    this.field.setAttribute('aria-expanded', 'true');
    this.place();
    this.mark(0);
  }

  private shut(): void {
    this.list.hidden = true;
    this.list.replaceChildren();
    this.field.setAttribute('aria-expanded', 'false');
    this.field.removeAttribute('aria-activedescendant');
  }

  private row({ tag, count, color }: CaptureTag, index: number): HTMLElement {
    const { fg, bg } = tagChipColors(color);
    const row = document.createElement('li');
    row.id = `tag-${index}`;
    row.className = 'tag-field-option';
    row.setAttribute('role', 'option');
    const name = document.createElement('span');
    name.className = 'tag-field-option-tag';
    name.textContent = `#${tag}`;
    name.style.color = fg;
    name.style.backgroundColor = bg;
    const uses = document.createElement('span');
    uses.className = 'tag-field-option-count';
    uses.textContent = `${count}×`;
    row.append(name, uses);
    row.addEventListener('mousemove', () => this.mark(index));
    row.addEventListener('click', () => this.take(index));
    return row;
  }

  private mark(index: number): void {
    this.marked = index;
    [...this.list.children].forEach((row, at) => {
      row.classList.toggle('active', at === index);
      row.setAttribute('aria-selected', String(at === index));
    });
    if (!this.list.hidden) {
      this.field.setAttribute('aria-activedescendant', `tag-${index}`);
      this.list.children[index]?.scrollIntoView({ block: 'nearest' });
    }
  }

  /**
   * Below the line, else above it, else on the roomier side with as many whole rows as fit, scrolled within. A window
   * too low for even one row gets no list. It lies over the slip, so nothing else moves.
   */
  private place(): void {
    if (this.list.hidden || this.token === null) {
      return;
    }
    const list = this.list;
    list.style.maxHeight = 'none';
    const box = textBox(this.field, this.token.from, this.token.to);
    const full = list.offsetHeight;
    const row = (list.firstElementChild as HTMLElement).offsetHeight;
    const frame = full - row * this.rows.length;
    const below = window.innerHeight - box.bottom - 2 * GAP;
    const above = box.top - 2 * GAP;
    const down = full <= below || (full > above && below >= above);
    const fits = Math.floor(((down ? below : above) - frame) / row);
    if (fits < 1) {
      this.shut();
      return;
    }
    const height = Math.min(full, frame + fits * row);
    list.style.maxHeight = `${height}px`;
    list.style.top = `${down ? box.bottom + GAP : box.top - GAP - height}px`;
    list.style.left = `${Math.max(GAP, Math.min(box.left, window.innerWidth - list.offsetWidth - GAP))}px`;
  }

  /** Typed into the field like any text, so undo takes it back and the slip keeps it. */
  private take(index: number): void {
    const entry = this.rows[index];
    if (entry === undefined || this.token === null || this.field.readOnly) {
      return;
    }
    const { from, to, insert, caret } = takeTag(this.field.value, this.token, entry.tag);
    this.close();
    this.field.focus();
    this.field.setSelectionRange(from, to);
    if (insert !== '') {
      document.execCommand('insertText', false, insert);
    }
    this.field.setSelectionRange(caret, caret);
    // What was just taken is not offered again.
    this.close();
  }

  private key(event: KeyboardEvent): void {
    if (this.list.hidden || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      return;
    }
    const rows = this.rows.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      this.mark((this.marked + (event.key === 'ArrowDown' ? 1 : rows - 1)) % rows);
    } else if (event.key === 'Escape') {
      this.close();
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      // Nothing left to complete: Enter is the line break it always is.
      if (performance.now() < this.quietUntil || (event.key === 'Enter' && this.rows[this.marked]?.tag === this.token?.query)) {
        this.close();
        return;
      }
      this.take(this.marked);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
