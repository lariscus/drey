// i18n: catalog
import type { FindChange, FindHeaderHandle, FindHeaderOptions, FindQuery, PluginI18nApi } from '../../../shared/plugin-api/renderer';
import { createIconElement } from '../icons/icon';
import { TagField, type TagFieldVocabulary } from '../tags';
import { LookInRow } from './look-in-row';
import { RowKeys } from './row-keys';

/** How long a count rests before it is read out. */
const ANNOUNCE_AFTER_MS = 1000;

/** What the header needs of the app. */
export interface FindHeaderHost {
  readonly t: PluginI18nApi['t'];
  readonly vocabulary: TagFieldVocabulary;
  /** Escape in the field: the focus goes back to the note. */
  toNote(): void;
}

/**
 * The head of a panel that finds things (`api.ui.createFindHeader`): one field for text and `#tags` with Clear, and below
 * it the row that says where to look, with room for the panel's own switches. Search and Tasks both draw it, each with a
 * query of its own. It also gives the list under it the keyboard: Down from the field, one Tab stop, Escape back.
 */
export class FindHeader implements FindHeaderHandle {
  readonly element = part('div', 'find-header');
  readonly actions = part('div', 'find-actions');
  private readonly box = part('div', 'find-field');
  private readonly live = part('span', 'find-live');
  private readonly clear: HTMLButtonElement;
  private readonly field: TagField;
  private readonly lookIn: LookInRow;
  private query: FindQuery;
  private keys: RowKeys | null = null;
  private announcing: number | undefined;

  constructor(
    private readonly host: FindHeaderHost,
    private readonly options: FindHeaderOptions,
  ) {
    this.query = options.query;
    this.clear = this.clearButton();
    this.field = this.tagField();
    this.lookIn = new LookInRow(host.t, (scope) => this.change({ scope }, 'scope'));
    const icon = part('span', 'find-field-icon');
    icon.appendChild(createIconElement(options.icon));
    this.box.append(icon, this.field.element, this.clear);
    const row = part('div', 'find-options');
    row.append(this.lookIn.element, this.actions);
    this.live.setAttribute('role', 'status');
    this.element.append(this.box, row, this.live);
    this.field.element.addEventListener('keydown', (event) => this.onKey(event));
    this.show(options.query);
  }

  show(query: FindQuery, state: { readonly withNotes?: boolean; readonly failed?: boolean } = {}): void {
    if (query.tags.join(' ') !== this.query.tags.join(' ')) {
      this.field.setValues(query.tags);
    }
    this.query = query;
    this.field.setText(query.text);
    const empty = query.tags.length === 0 && query.text === '';
    this.clear.disabled = empty;
    this.clear.title = this.host.t(empty ? 'search.clear_empty' : 'search.clear');
    this.lookIn.show(query.scope, state.withNotes === true);
    this.box.classList.toggle('find-field--error', state.failed === true);
  }

  focus(): void {
    this.field.focusAll();
  }

  attachList(list: HTMLElement): void {
    this.keys?.dispose();
    this.keys = new RowKeys(list, () => this.field.focus());
  }

  announce(text: string): void {
    window.clearTimeout(this.announcing);
    this.announcing = window.setTimeout(() => (this.live.textContent = text), ANNOUNCE_AFTER_MS);
  }

  dispose(): void {
    window.clearTimeout(this.announcing);
    this.keys?.dispose();
    this.field.dispose();
    this.element.remove();
  }

  private change(part: Partial<FindQuery>, cause: FindChange): void {
    this.query = { ...this.query, ...part };
    this.options.onChange(this.query, cause);
  }

  private tagField(): TagField {
    return new TagField(this.host.vocabulary, {
      values: this.query.tags,
      onChange: (tags) => this.change({ tags }, 'tags'),
      ariaLabel: this.options.label,
      freeText: {
        value: this.query.text,
        onInput: (text) => this.change({ text }, 'text'),
        onSubmit: () => this.change({}, 'submit'),
      },
    });
  }

  private clearButton(): HTMLButtonElement {
    const button = part('button', 'icon-btn');
    button.type = 'button';
    button.setAttribute('aria-label', this.host.t('search.clear'));
    button.appendChild(createIconElement('x'));
    button.addEventListener('click', () => {
      this.field.focus();
      this.field.setValues([]);
      this.change({ tags: [], text: '' }, 'clear');
    });
    return button;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || !(event.target instanceof HTMLTextAreaElement)) {
      return;
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.host.toNote();
    } else if (event.key === 'ArrowDown' && this.leavesDown(event.target) && this.keys?.enter() === true) {
      event.preventDefault();
    }
  }

  /** In a query of several lines Down first walks through these. */
  private leavesDown(input: HTMLTextAreaElement): boolean {
    const oneLine = input.clientHeight < 1.5 * Number.parseFloat(getComputedStyle(input).lineHeight || '20');
    return oneLine || Number.isNaN(input.clientHeight) || input.selectionEnd === input.value.length;
  }
}

function part<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}
