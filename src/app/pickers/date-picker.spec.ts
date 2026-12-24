// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../shared/i18n';
import { formatDate } from '../../../shared/timestamp';
import { keyMove, openDatePicker, weekdayLetters, type PickerDeps } from './date-picker';
import { closeOpenPicker } from './picker-popover';

const deps: PickerDeps = {
  holdOverlay: () => () => undefined,
  t: (key, params) => i18n.t(key, params),
  locale: 'en',
  icon: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
};

const anchor = { left: 10, top: 10 };
const picker = (): HTMLElement => document.querySelector('.date-picker') as HTMLElement;
const key = (target: Element, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
};

afterEach(() => closeOpenPicker());

it('holds native surfaces back exactly while it is open', () => {
  const release = vi.fn();
  openDatePicker({ ...deps, holdOverlay: () => release }, { anchor, value: '2026-10-15', onCommit: () => undefined });
  expect(release).not.toHaveBeenCalled();
  closeOpenPicker();
  closeOpenPicker();
  expect(release).toHaveBeenCalledTimes(1);
});

describe('the drawn date picker (req-471)', () => {
  it('speaks English whatever the OS locale', () => {
    openDatePicker(deps, { anchor, value: '2026-10-15', onCommit: () => undefined });
    const root = picker();
    expect(root.getAttribute('aria-label')).toBe('Choose a date');
    expect(root.querySelector('.date-picker-month')?.textContent).toBe('October 2026');
    expect([...root.querySelectorAll('.date-picker-weekday')].map((n) => n.textContent)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    expect([...root.querySelectorAll('.date-picker-action')].map((n) => n.textContent)).toEqual(['Today', 'Clear']);
    expect(root.querySelector('[aria-label="Previous month"]')).not.toBeNull();
    expect(root.querySelector('[aria-label="Next month"]')).not.toBeNull();
  });

  it('opens on the chosen day, marks it and today', () => {
    openDatePicker(deps, { anchor, value: '2026-10-15', onCommit: () => undefined });
    const chosen = picker().querySelector('.date-picker-day.selected') as HTMLElement;
    expect(chosen.dataset['iso']).toBe('2026-10-15');
    expect(chosen.getAttribute('aria-label')).toBe('Thursday, October 15, 2026');
    expect(document.activeElement).toBe(chosen);

    closeOpenPicker();
    openDatePicker(deps, { anchor, value: null, onCommit: () => undefined });
    const today = picker().querySelector('.date-picker-day.today') as HTMLElement;
    expect(today.dataset['iso']).toBe(formatDate(new Date()));
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(picker().querySelector('[data-action="clear"]')).toBeNull();
  });

  it('commits a clicked day, Today and Clear', () => {
    const onCommit = vi.fn();
    openDatePicker(deps, { anchor, value: '2026-10-15', onCommit });
    (picker().querySelector('[data-iso="2026-10-20"]') as HTMLElement).click();
    expect(onCommit).toHaveBeenLastCalledWith('2026-10-20');
    expect(picker()).toBeNull();

    openDatePicker(deps, { anchor, value: '2026-10-15', onCommit });
    (picker().querySelector('[data-action="clear"]') as HTMLElement).click();
    expect(onCommit).toHaveBeenLastCalledWith(null);

    openDatePicker(deps, { anchor, value: '2026-10-15', onCommit });
    (picker().querySelector('[data-action="today"]') as HTMLElement).click();
    expect(onCommit).toHaveBeenLastCalledWith(formatDate(new Date()));
  });

  it('pages months with the arrows in the head', () => {
    openDatePicker(deps, { anchor, value: '2026-01-10', onCommit: () => undefined });
    (picker().querySelector('[aria-label="Previous month"]') as HTMLElement).click();
    expect(picker().querySelector('.date-picker-month')?.textContent).toBe('December 2025');
  });

  it('walks with the keyboard and commits with Enter', () => {
    const onCommit = vi.fn();
    openDatePicker(deps, { anchor, value: '2026-10-31', onCommit });
    key(document.activeElement!, 'ArrowRight');
    expect(picker().querySelector('.date-picker-month')?.textContent).toBe('November 2026');
    expect((document.activeElement as HTMLElement).dataset['iso']).toBe('2026-11-01');
    key(document.activeElement!, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('2026-11-01');
  });

  it('cancels on Escape and on a press outside', () => {
    const onCommit = vi.fn();
    const onCancel = vi.fn();
    openDatePicker(deps, { anchor, value: null, onCommit, onCancel });
    key(document.activeElement!, 'Escape');
    expect(picker()).toBeNull();
    openDatePicker(deps, { anchor, value: null, onCommit, onCancel });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(picker()).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe('keyMove', () => {
  it('maps the keys to days', () => {
    expect(keyMove({ key: 'ArrowUp' }, '2026-11-23')).toBe('2026-11-16');
    expect(keyMove({ key: 'PageDown' }, '2026-01-31')).toBe('2026-02-28');
    expect(keyMove({ key: 'Home' }, '2026-11-26')).toBe('2026-11-23');
    expect(keyMove({ key: 'End' }, '2026-11-23')).toBe('2026-11-29');
    expect(keyMove({ key: ' ' }, '2026-11-23')).toBe('commit');
    expect(keyMove({ key: 'a' }, '2026-11-23')).toBeNull();
  });

  it('names weekdays Monday first', () => {
    expect(weekdayLetters('en')).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  });
});
