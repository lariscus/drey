import type { ConversationModels, DreyPluginApi, ModelChoice } from '../../../../shared/plugin-api/renderer';
import { el, icon } from './dom';
import { showAnchoredPicker } from './picker-frame';
import { foldText } from '../../../../shared/section-search';

/** One row of the menu: a profile, a model (null = the responder's own) or an effort (null = the default). */
interface MenuRow {
  readonly kind: 'profile' | 'model' | 'effort';
  readonly id: string | null;
  readonly label: string;
  readonly detail: string;
  /** What a model cannot do, a line each. */
  readonly lacks?: readonly string[];
  /** Why it cannot be picked: greyed. */
  readonly unavailable?: string;
}

/**
 * req-400 / req-873 / req-880: what the composer's model button names — the picked option, else the responder's own
 * model, else *<name>'s model*; with no default row and nothing picked, *No model set*. The picked effort follows.
 */
export function modelLabel(api: Pick<DreyPluginApi, 'i18n'>, name: string, models: ConversationModels): string {
  const picked = models.selected === null ? undefined : (models.options.find((option) => option.id === models.selected)?.label ?? models.selected);
  const model =
    picked !== undefined
      ? picked
      : models.default === undefined
        ? api.i18n.t('conversation.composer.no_model')
        : models.default.label !== ''
          ? models.default.label
          : api.i18n.t('conversation.composer.target_model', { name });
  const effort = models.effort?.selected == null ? undefined : models.effort.options.find((option) => option.id === models.effort?.selected);
  const profile = profileOf(models);
  if (profile !== undefined) {
    // The profile says the model and the effort as well, unless others were picked for the chat.
    return [profile, ...(picked === undefined ? [] : [picked]), ...(effort === undefined ? [] : [effort.label])].join(' · ');
  }
  return effort === undefined ? model : api.i18n.t('conversation.composer.model_with_effort', { model, effort: effort.label });
}

const profileOf = ({ profiles }: ConversationModels): string | undefined => profiles?.options.find(({ id }) => id === profiles.selected)?.label;

function profileRows({ profiles }: ConversationModels): readonly MenuRow[] {
  return (profiles?.options ?? []).map(({ id, label, unavailable }) => ({ kind: 'profile', id, label, detail: '', ...(unavailable === undefined ? {} : { unavailable }) }));
}

/** The model rows: the responder's own model first (*<name>'s model*) where it has one, then the options. */
export function modelRows(api: Pick<DreyPluginApi, 'i18n'>, name: string, models: ConversationModels): readonly MenuRow[] {
  const own: MenuRow[] = models.default === undefined ? [] : [{ kind: 'model', id: null, label: api.i18n.t('conversation.composer.target_model', { name: profileOf(models) ?? name }), detail: models.default.label }];
  return [...own, ...models.options.map((option) => ({ kind: 'model' as const, id: option.id, label: option.label, detail: option.detail ?? (option.label === option.id ? '' : option.id), ...(option.lacks === undefined ? {} : { lacks: option.lacks }), ...(option.unavailable === undefined ? {} : { unavailable: option.unavailable }) }))];
}

/** req-873: the effort rows — *Default* first (with the level it stands for, where the responder names one), then the levels the picked model takes. */
export function effortRows(api: Pick<DreyPluginApi, 'i18n'>, models: ConversationModels): readonly MenuRow[] {
  if (models.effort === undefined || models.effort.options.length === 0) {
    return [];
  }
  const none = models.effort.unavailable;
  const greyed = (why: string | undefined): Pick<MenuRow, 'unavailable'> => (why === undefined ? {} : { unavailable: why });
  return [
    { kind: 'effort', id: null, label: api.i18n.t('conversation.composer.effort_default'), detail: models.effort.default ?? '', ...greyed(none) },
    ...models.effort.options.map((option) => ({ kind: 'effort' as const, id: option.id, label: option.label, detail: '', ...greyed(none ?? option.unavailable) })),
  ];
}

const isCurrent = (models: ConversationModels, row: MenuRow): boolean =>
  row.id === { profile: models.profiles?.selected ?? null, model: models.selected, effort: models.effort?.selected ?? null }[row.kind];

const choiceOf = ({ kind, id }: MenuRow): ModelChoice => (kind === 'profile' ? { profile: id ?? '' } : kind === 'model' ? { model: id } : { effort: id });

const REFUSED = { profile: 'conversation.composer.profile_refused', model: 'conversation.composer.model_refused', effort: 'conversation.composer.effort_refused' } as const;

/** Who the menu is for: the responder's name (its own model's row) and where a pick goes. */
export interface ModelMenuHost {
  readonly name: string;
  choose(choice: ModelChoice): Promise<void>;
  /** After a pick went through or was refused: the button reads the menu again. */
  picked(): void;
  /** The menu is gone. */
  closed?(): void;
}

/** An open menu: shows the lists read anew once they are in. */
export interface ModelMenu {
  update(models: ConversationModels): void;
}

/**
 * req-880: the ONE model and effort menu of the composer, for every responder (it replaces the Assistant's own picker
 * and the targets' one). Right above the model button (owner 2026-12-12), the current rows checked: the model rows,
 * filtered as typed where the responder takes a typed id, then the field for it; a section *Effort* where the picked
 * model takes one. A refusal is shown, nothing changes.
 */
export function openModelMenu(api: Pick<DreyPluginApi, 'i18n' | 'ui'>, anchor: HTMLElement, host: ModelMenuHost, first: ModelsOrWait): ModelMenu {
  let models = first;
  let filter = '';
  let activeIndex = 0;
  const box = el('div', 'assistant-picker assistant-model-menu');
  box.setAttribute('aria-label', api.i18n.t('conversation.composer.model_picker'));
  const profiles = el('div', 'assistant-model-profiles');
  const head = el('div', 'assistant-picker-head');
  const body = el('div', 'assistant-picker-body');
  box.append(profiles, head, body);
  const filterInput = el('input', 'assistant-picker-input') as HTMLInputElement;
  filterInput.type = 'text';
  filterInput.placeholder = api.i18n.t('conversation.composer.model_filter');
  const listBox = el('div', 'assistant-picker-list');
  listBox.tabIndex = 0;
  const handInput = el('input', 'assistant-picker-input') as HTMLInputElement;
  handInput.type = 'text';
  handInput.placeholder = api.i18n.t('conversation.composer.model_typed');
  const useButton = el('button', 'assistant-picker-use', api.i18n.t('conversation.composer.model_use')) as HTMLButtonElement;
  useButton.type = 'button';
  const hand = el('div', 'assistant-picker-hand');
  hand.append(handInput, useButton);

  let close: () => void = () => undefined;
  const apply = (choice: ModelChoice, kind: MenuRow['kind']): void => {
    close();
    host.choose(choice).then(host.picked, (error: unknown) => {
      void api.ui.showMessage(error instanceof Error ? error.message : String(error), api.i18n.t(REFUSED[kind]));
      host.picked();
    });
  };
  const choose = (row: MenuRow): void => {
    if (row.unavailable !== undefined) {
      return;
    }
    if (models !== null && isCurrent(models, row)) {
      close();
      return;
    }
    apply(choiceOf(row), row.kind);
  };
  const commitHand = (): void => {
    const typed = handInput.value.trim();
    apply({ model: typed === '' ? null : typed }, 'model');
  };

  const visibleModels = (): readonly MenuRow[] => {
    if (models === null) {
      return [];
    }
    const query = foldText(filter.trim());
    return modelRows(api, host.name, models).filter((row) => query === '' || foldText(row.label).includes(query) || foldText(row.id ?? '').includes(query));
  };
  const rows = (): readonly MenuRow[] => (models === null ? [] : [...profileRows(models), ...visibleModels(), ...effortRows(api, models)]);

  const rowElOf = (row: MenuRow, index: number): HTMLElement => {
    const current = models !== null && isCurrent(models, row);
    const rowEl = el('div', 'assistant-picker-row' + (index === activeIndex ? ' active' : '') + (current ? ' current' : '') + (row.kind === 'effort' ? ' effort' : '') + (row.unavailable === undefined ? '' : ' unavailable'));
    rowEl.setAttribute('role', 'option');
    rowEl.setAttribute('aria-selected', String(current));
    if (row.unavailable !== undefined) {
      rowEl.setAttribute('aria-disabled', 'true');
      rowEl.title = row.unavailable;
    }
    rowEl.append(el('span', 'model-row-label', row.label));
    if (row.detail !== '') {
      rowEl.append(el('span', 'assistant-picker-detail', row.detail));
    }
    if (current) {
      rowEl.append(icon('check'));
    }
    // The reason stands under a model; for the levels it stands once over all, or in the tooltip of the one.
    const lines = row.kind === 'effort' ? [] : row.unavailable === undefined ? (row.lacks ?? []) : [row.unavailable];
    lines.forEach((text) => rowEl.append(el('span', 'model-row-lack', text)));
    rowEl.addEventListener('click', () => choose(row));
    rowEl.addEventListener('mousemove', () => {
      if (activeIndex !== index) {
        activeIndex = index;
        renderRows();
      }
    });
    return rowEl;
  };

  const section = (label: string, list: readonly MenuRow[], first: number): HTMLElement => {
    const group = el('div', 'assistant-model-section');
    group.setAttribute('role', 'listbox');
    group.setAttribute('aria-label', label);
    list.forEach((row, offset) => group.appendChild(rowElOf(row, first + offset)));
    return group;
  };

  const renderRows = (): void => {
    listBox.textContent = '';
    profiles.textContent = '';
    if (models === null) {
      return;
    }
    const shown = visibleModels();
    activeIndex = Math.min(activeIndex, Math.max(0, rows().length - 1));
    const own = profileRows(models);
    if (own.length > 0) {
      const profileHead = el('div', 'assistant-picker-head', api.i18n.t('conversation.composer.profile_section'));
      profileHead.setAttribute('aria-hidden', 'true');
      profiles.append(profileHead, section(api.i18n.t('conversation.composer.profile_section'), own, 0));
    }
    listBox.appendChild(section(api.i18n.t('conversation.composer.model_picker'), shown, own.length));
    if (shown.length === 0 && models.typed === true) {
      listBox.appendChild(el('div', 'assistant-picker-empty', api.i18n.t(models.options.length === 0 ? 'conversation.composer.model_none_listed' : 'conversation.composer.model_no_match')));
    }
    const efforts = effortRows(api, models);
    if (efforts.length > 0) {
      const effortHead = el('div', 'assistant-model-section-head', api.i18n.t('conversation.composer.effort_section'));
      effortHead.setAttribute('aria-hidden', 'true');
      listBox.append(effortHead, ...(models.effort?.unavailable === undefined ? [] : [el('div', 'assistant-model-why', models.effort.unavailable)]), section(api.i18n.t('conversation.composer.effort_section'), efforts, own.length + shown.length));
    }
  };

  const render = (): void => {
    // While a deleted profile has the chat there is no model to pick.
    head.hidden = body.hidden = models?.profiles?.options.some(({ id, unavailable }) => id === models?.profiles?.selected && unavailable !== undefined) === true;
    head.textContent = models?.source === undefined ? api.i18n.t('conversation.composer.model_picker') : api.i18n.t('conversation.composer.model_picker_of', { source: models.source });
    // Asked before the field leaves the body: that takes the focus from it.
    const isTyping = document.activeElement === handInput;
    body.textContent = '';
    if (models?.note !== undefined) {
      body.appendChild(el('div', 'assistant-picker-note', models.note));
    }
    const typed = models?.typed === true;
    if (typed && models !== null && models.options.length > 0) {
      body.appendChild(filterInput);
    }
    body.appendChild(listBox);
    if (typed) {
      if (!isTyping) {
        // The field is for the provider's ids; the pick of a model with a name of its own does not stand in it.
        const picked = models?.options.find((option) => option.id === models?.selected);
        handInput.value = picked !== undefined && picked.label !== picked.id ? '' : (models?.selected ?? '');
      }
      body.appendChild(hand);
    }
    renderRows();
  };

  filterInput.addEventListener('input', () => {
    filter = filterInput.value;
    activeIndex = 0;
    renderRows();
  });
  handInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      commitHand();
    }
  });
  useButton.addEventListener('click', commitHand);
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.target === handInput) {
      return;
    }
    const list = rows();
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && list.length > 0) {
      event.preventDefault();
      activeIndex = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
      renderRows();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const row = list[activeIndex];
      if (row !== undefined) {
        choose(row);
      }
    }
  });

  const startAtCurrent = (): void => {
    activeIndex = Math.max(0, rows().findIndex((row) => row.kind === 'model' && models !== null && isCurrent(models, row)));
  };
  startAtCurrent();
  render();
  close = showAnchoredPicker(box, anchor, () => window.setTimeout(() => (box.contains(filterInput) ? filterInput : listBox).focus(), 0), {
    holdOverlay: (element) => api.ui.holdOverlay(element),
    closed: () => host.closed?.(),
  });
  return {
    update: (next) => {
      const focused = document.activeElement;
      models = next;
      startAtCurrent();
      render();
      if (focused instanceof HTMLElement && box.contains(focused)) {
        focused.focus();
      } else if (box.isConnected) {
        (box.contains(filterInput) ? filterInput : listBox).focus();
      }
    },
  };
}

/** The menu's first lists: what the responder keeps, or null while the first read is still out. */
export type ModelsOrWait = ConversationModels | null;
