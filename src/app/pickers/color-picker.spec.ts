// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../shared/i18n';
import { openColorPicker } from './color-picker';
import type { PickerDeps } from './date-picker';
import { closeOpenPicker } from './picker-popover';

const deps: PickerDeps = {
  holdOverlay: () => () => undefined,
  t: (key, params) => i18n.t(key, params),
  locale: 'en',
  icon: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
};
const anchor = { left: 10, top: 10 };
const root = (): HTMLElement => document.querySelector('.color-picker') as HTMLElement;
const hexField = (): HTMLInputElement => root().querySelector('.color-picker-hex') as HTMLInputElement;
const key = (target: Element, name: string, shiftKey = false): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true }));
};

afterEach(() => closeOpenPicker());

it('holds native surfaces back exactly while it is open', () => {
  const release = vi.fn();
  openColorPicker({ ...deps, holdOverlay: () => release }, { anchor, value: '#c96442', onCommit: () => undefined });
  expect(release).not.toHaveBeenCalled();
  closeOpenPicker();
  closeOpenPicker();
  expect(release).toHaveBeenCalledTimes(1);
});

describe('the drawn colour picker (req-471)', () => {
  it('labels its parts in English and shows the start colour', () => {
    openColorPicker(deps, { anchor, value: '#C96442', onCommit: () => undefined });
    expect(root().getAttribute('aria-label')).toBe('Choose a color');
    expect(root().querySelector('.color-picker-area')?.getAttribute('aria-label')).toBe('Saturation and brightness');
    expect(root().querySelector('.color-picker-hue')?.getAttribute('aria-label')).toBe('Hue');
    expect(hexField().getAttribute('aria-label')).toBe('Hex value');
    expect(hexField().value).toBe('#c96442');
  });

  it('previews a typed hex and commits it with Enter', () => {
    const onInput = vi.fn();
    const onCommit = vi.fn();
    openColorPicker(deps, { anchor, value: '#c96442', onInput, onCommit });
    hexField().value = '#4f9a90';
    hexField().dispatchEvent(new Event('input'));
    expect(onInput).toHaveBeenLastCalledWith('#4f9a90');
    key(hexField(), 'Enter');
    expect(onCommit).toHaveBeenCalledWith('#4f9a90');
    expect(root()).toBeNull();
  });

  it('moves brightness and hue with the arrow keys', () => {
    const onInput = vi.fn();
    openColorPicker(deps, { anchor, value: '#ff0000', onInput, onCommit: () => undefined });
    key(root().querySelector('.color-picker-area')!, 'ArrowDown', true);
    expect(onInput).toHaveBeenLastCalledWith('#e60000');
    key(root().querySelector('.color-picker-hue')!, 'ArrowRight', true);
    expect(hexField().value).not.toBe('#e60000');
  });

  it('goes back to the start colour on Escape and commits on a press outside', () => {
    const onInput = vi.fn();
    const onCommit = vi.fn();
    const onCancel = vi.fn();
    openColorPicker(deps, { anchor, value: '#c96442', onInput, onCommit, onCancel });
    hexField().value = '#000000';
    hexField().dispatchEvent(new Event('input'));
    key(hexField(), 'Escape');
    expect(onInput).toHaveBeenLastCalledWith('#c96442');
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onCommit).not.toHaveBeenCalled();

    openColorPicker(deps, { anchor, value: '#c96442', onCommit });
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(onCommit).toHaveBeenCalledWith('#c96442');
  });
});
