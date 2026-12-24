import type {
  SettingsButtonOptions,
  SettingsCardHandle,
  SettingsCardOptions,
  SettingsNumberOptions,
  SettingsRowHandle,
  SettingsRowOptions,
  SettingsSelectOptions,
  SettingsTextOptions,
  SettingsToggleOptions,
  SettingsUi,
} from '../../../shared/plugin-api/renderer';

/**
 * The Settings builder (req-491, board `settings-cards.html`): the one card,
 * row and switch every Settings page is drawn with. Plain DOM, no Angular --
 * plugin pages get it as `api.ui.settings`; the Angular pages write the same
 * DOM through `<app-set-card>` / `<app-set-row>` (`settings-card.ts`), and a
 * spec holds the two to one structure. The look is `settings-ui.css`, block
 * "Cards, rows and switches".
 */
export function createSettingsUi(): SettingsUi {
  return { card: createSettingsCard };
}

let nextId = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function createSettingsCard(options: SettingsCardOptions = {}): SettingsCardHandle {
  const group = el('section', 'sc-group');
  if (options.section) {
    group.dataset['settingsSection'] = options.section;
  }
  let head: HTMLElement | null = null;
  if (options.title) {
    head = el('h3', 'sc-head');
    head.append(el('span', undefined, options.title));
    group.append(head);
  }
  const card = el('div', 'sc-card');
  group.append(card);
  return {
    element: group,
    card,
    row: (row) => {
      const handle = createSettingsRow(row);
      card.append(handle.element);
      return handle;
    },
    block: (content) => {
      const block = el('div', 'sc-block');
      block.append(content);
      card.append(block);
    },
    headButton: (button) => {
      if (head === null) {
        head = el('h3', 'sc-head');
        group.prepend(head);
      }
      const node = makeButton(button);
      head.append(node);
      return node;
    },
  };
}

export function createSettingsRow(options: SettingsRowOptions): SettingsRowHandle {
  const row = el('div', 'sc-row');
  row.classList.toggle('sc-sub', options.sub === true);
  row.classList.toggle('sc-danger', options.danger === true);
  if (options.key) {
    row.dataset['settingKey'] = options.key;
  }
  const text = el('div', 'sc-text');
  const name = el('label', 'sc-name', options.label);
  text.append(name);
  let desc: HTMLElement | null = null;
  const setDescription = (value: string): void => {
    if (value === '') {
      desc?.remove();
      desc = null;
      return;
    }
    if (desc === null) {
      desc = el('p', 'sc-desc');
      text.append(desc);
    }
    desc.textContent = value;
  };
  if (options.description) {
    setDescription(options.description);
  }
  const ctl = el('div', 'sc-ctl');
  row.append(text, ctl);

  /** The first labelable control takes the row's name as its label. */
  const labelled = (control: HTMLInputElement | HTMLSelectElement): void => {
    if (name.htmlFor === '') {
      control.id = control.id || `sc-${++nextId}`;
      name.htmlFor = control.id;
    }
    ctl.append(control);
  };

  return {
    element: row,
    toggle: (o) => {
      const input = makeToggle(o);
      labelled(input);
      return input;
    },
    select: (o) => {
      const select = makeSelect(o);
      labelled(select);
      return select;
    },
    text: (o) => {
      const input = makeText(o);
      labelled(input);
      return input;
    },
    number: (o) => {
      const input = makeNumber(o);
      labelled(input);
      return input;
    },
    button: (o) => {
      const button = makeButton(o);
      ctl.append(button);
      return button;
    },
    value: (value) => {
      const node = el('span', 'sc-value', value);
      ctl.append(node);
      return node;
    },
    custom: (node) => {
      ctl.append(node);
    },
    setDescription,
  };
}

function makeToggle(o: SettingsToggleOptions): HTMLInputElement {
  const input = el('input', 'sc-switch');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.checked = o.value;
  input.disabled = o.disabled === true;
  input.addEventListener('change', () => o.onChange(input.checked));
  return input;
}

function makeSelect(o: SettingsSelectOptions): HTMLSelectElement {
  const select = el('select');
  for (const option of o.options) {
    const node = el('option', undefined, option.label);
    node.value = option.value;
    select.append(node);
  }
  select.value = o.value;
  select.disabled = o.disabled === true;
  select.addEventListener('change', () => o.onChange(select.value));
  return select;
}

function makeText(o: SettingsTextOptions): HTMLInputElement {
  const input = el('input');
  input.type = o.type ?? 'text';
  input.value = o.value;
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.disabled = o.disabled === true;
  input.classList.toggle('mono-input', o.mono === true);
  input.classList.toggle('sc-wide', o.wide === true);
  input.addEventListener('change', () => o.onChange(input.value));
  return input;
}

function makeNumber(o: SettingsNumberOptions): HTMLInputElement {
  const input = el('input');
  input.type = 'number';
  input.value = String(o.value);
  if (o.min !== undefined) {
    input.min = String(o.min);
  }
  if (o.max !== undefined) {
    input.max = String(o.max);
  }
  if (o.step !== undefined) {
    input.step = String(o.step);
  }
  input.disabled = o.disabled === true;
  input.addEventListener('change', () => {
    const value = Number(input.value);
    if (Number.isFinite(value)) {
      o.onChange(value);
    }
  });
  return input;
}

function makeButton(o: SettingsButtonOptions): HTMLButtonElement {
  const button = el('button', o.kind === 'primary' ? 'primary' : 'ghost', o.label);
  button.type = 'button';
  button.classList.toggle('danger', o.danger === true);
  button.disabled = o.disabled === true;
  button.addEventListener('click', () => o.onClick());
  return button;
}
