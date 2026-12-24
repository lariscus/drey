// i18n: catalog
/**
 * The drawn date picker (req-471, SDK 1.85 `ui.pickDate`): the Calendar
 * panel's month grid (`shared/month-grid.ts`) in a popover. It replaces
 * Chromium's native `<input type="date">`, whose calendar follows the OS
 * language. Month and day names come from `Intl` in the UI locale, the
 * buttons from the catalog. A click on a day commits it; arrows move by a
 * day or a week, Page Up/Down by a month, Home/End to the week's ends,
 * Enter commits the focused day, Escape cancels.
 */
import type { I18n } from '../../../shared/i18n';
import { addDays, addMonths, monthGrid, parseIsoDate, shiftMonth, yearMonthOf, type YearMonth } from '../../../shared/month-grid';
import type { DatePickerOptions } from '../../../shared/plugin-api/renderer';
import { formatDate } from '../../../shared/timestamp';
import { openPickerPopover, pickerEl } from './picker-popover';

/** What the picker needs of the host. */
export interface PickerDeps {
  readonly t: I18n['t'];
  readonly locale: string;
  readonly icon: (name: string) => SVGElement;
  /** Holds native surfaces back while the picker is open; the answer lets them return. */
  readonly holdOverlay: () => () => void;
}

/** 2024-01-01 was a Monday: the first of seven days the weekday row names. */
const A_MONDAY = new Date(2024, 0, 1);

/** Monday-first one-letter weekday names in `locale` (`M T W T F S S` in English). */
export function weekdayLetters(locale: string): readonly string[] {
  const format = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  return Array.from({ length: 7 }, (_, i) => format.format(new Date(2024, 0, A_MONDAY.getDate() + i)));
}

/** Opens the date picker; returns its close function. */
export function openDatePicker(deps: PickerDeps, options: DatePickerOptions): () => void {
  const { t, locale } = deps;
  const today = formatDate(new Date());
  const chosen = options.value !== null && parseIsoDate(options.value) !== null ? options.value : null;
  let focusIso = chosen ?? today;
  let shown: YearMonth = yearMonthOf(focusIso);
  let done = false;

  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
  const dayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });

  const root = pickerEl('div', 'date-picker');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', t('picker.date.dialog'));

  const head = pickerEl('div', 'date-picker-head');
  const label = pickerEl('span', 'date-picker-month');
  label.setAttribute('aria-live', 'polite');
  const prev = navButton(deps, 'chevron-left', t('picker.date.previous_month'));
  const next = navButton(deps, 'chevron-right', t('picker.date.next_month'));
  head.append(label, prev, next);

  const weekdays = pickerEl('div', 'date-picker-weekdays');
  for (const letter of weekdayLetters(locale)) {
    weekdays.append(pickerEl('span', 'date-picker-weekday', letter));
  }
  weekdays.setAttribute('aria-hidden', 'true');

  const grid = pickerEl('div', 'date-picker-grid');
  grid.setAttribute('role', 'grid');

  const foot = pickerEl('div', 'date-picker-foot');
  const todayButton = pickerEl('button', 'date-picker-action', t('picker.date.today'));
  todayButton.type = 'button';
  todayButton.dataset['action'] = 'today';
  foot.append(todayButton);
  if (chosen !== null) {
    const clearButton = pickerEl('button', 'date-picker-action', t('picker.date.clear'));
    clearButton.type = 'button';
    clearButton.dataset['action'] = 'clear';
    clearButton.addEventListener('click', () => commit(null));
    foot.append(clearButton);
  }

  root.append(head, weekdays, grid, foot);

  const render = (): void => {
    label.textContent = monthFormat.format(new Date(shown.year, shown.month, 1));
    grid.replaceChildren();
    for (const week of monthGrid(shown.year, shown.month)) {
      const row = pickerEl('div', 'date-picker-row');
      row.setAttribute('role', 'row');
      for (const day of week) {
        const cell = pickerEl('button', 'date-picker-day', String(day.dayOfMonth));
        cell.type = 'button';
        cell.setAttribute('role', 'gridcell');
        cell.dataset['iso'] = day.iso;
        cell.tabIndex = day.iso === focusIso ? 0 : -1;
        cell.setAttribute('aria-label', dayFormat.format(parseIsoDate(day.iso)!));
        cell.setAttribute('aria-selected', String(day.iso === chosen));
        cell.classList.toggle('out', !day.inMonth);
        cell.classList.toggle('today', day.iso === today);
        cell.classList.toggle('selected', day.iso === chosen);
        if (day.iso === today) {
          cell.setAttribute('aria-current', 'date');
        }
        row.append(cell);
      }
      grid.append(row);
    }
  };

  const focusDay = (iso: string): void => {
    focusIso = iso;
    const target = yearMonthOf(iso);
    if (target.year !== shown.year || target.month !== shown.month) {
      shown = target;
    }
    render();
    grid.querySelector<HTMLButtonElement>(`[data-iso="${iso}"]`)?.focus();
  };

  const commit = (value: string | null): void => {
    if (done) {
      return;
    }
    done = true;
    close();
    options.onCommit(value);
  };

  prev.addEventListener('click', () => {
    shown = shiftMonth(shown, -1);
    render();
  });
  next.addEventListener('click', () => {
    shown = shiftMonth(shown, 1);
    render();
  });
  todayButton.addEventListener('click', () => commit(today));
  grid.addEventListener('click', (event) => {
    const iso = (event.target as HTMLElement).closest<HTMLElement>('.date-picker-day')?.dataset['iso'];
    if (iso !== undefined) {
      commit(iso);
    }
  });
  grid.addEventListener('keydown', (event) => {
    const move = keyMove(event, focusIso);
    if (move === 'commit') {
      event.preventDefault();
      commit(focusIso);
    } else if (move !== null) {
      event.preventDefault();
      focusDay(move);
    }
  });

  render();
  const close = openPickerPopover(root, options.anchor, () => {
    if (!done) {
      done = true;
      options.onCancel?.();
    }
  }, deps.holdOverlay);
  grid.querySelector<HTMLButtonElement>(`[data-iso="${focusIso}"]`)?.focus();
  return () => {
    done = true;
    close();
  };
}

/** The day a key moves the focus to, `commit` for Enter/Space, null for any other key. */
export function keyMove(event: Pick<KeyboardEvent, 'key'>, iso: string): string | 'commit' | null {
  const weekday = ((parseIsoDate(iso)?.getDay() ?? 1) + 6) % 7;
  switch (event.key) {
    case 'ArrowLeft':
      return addDays(iso, -1);
    case 'ArrowRight':
      return addDays(iso, 1);
    case 'ArrowUp':
      return addDays(iso, -7);
    case 'ArrowDown':
      return addDays(iso, 7);
    case 'PageUp':
      return addMonths(iso, -1);
    case 'PageDown':
      return addMonths(iso, 1);
    case 'Home':
      return addDays(iso, -weekday);
    case 'End':
      return addDays(iso, 6 - weekday);
    case 'Enter':
    case ' ':
      return 'commit';
    default:
      return null;
  }
}

function navButton(deps: PickerDeps, icon: string, label: string): HTMLButtonElement {
  const button = pickerEl('button', 'icon-btn');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(deps.icon(icon));
  return button;
}
