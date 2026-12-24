// i18n: catalog
/**
 * The drawn colour picker (req-471, SDK 1.85 `ui.pickColor`): a
 * saturation/brightness area, a hue strip and a hex field in a popover.
 * It replaces the native `<input type="color">`, which on Windows opens
 * the operating system's colour dialog in the OS language. Every change
 * reaches `onInput` (live preview); Enter or a press outside commits;
 * Escape goes back to the starting colour. Both sliders take the arrow
 * keys (Shift for bigger steps).
 */
import { hexToHsv, hsvToHex, normalizeHex, type Hsv } from '../../../shared/color-hsv';
import type { ColorPickerOptions } from '../../../shared/plugin-api/renderer';
import type { PickerDeps } from './date-picker';
import { openPickerPopover, pickerEl } from './picker-popover';

/** Opens the colour picker; returns its close function. */
export function openColorPicker(deps: PickerDeps, options: ColorPickerOptions): () => void {
  const { t } = deps;
  const start = normalizeHex(options.value) ?? '#000000';
  let hsv: Hsv = hexToHsv(start);
  let hex = start;
  let done = false;

  const root = pickerEl('div', 'color-picker');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', t('picker.color.dialog'));

  const area = pickerEl('div', 'color-picker-area');
  area.tabIndex = 0;
  area.setAttribute('role', 'slider');
  area.setAttribute('aria-label', t('picker.color.area'));
  const areaThumb = pickerEl('span', 'color-picker-thumb');
  area.append(areaThumb);

  const hue = pickerEl('div', 'color-picker-hue');
  hue.tabIndex = 0;
  hue.setAttribute('role', 'slider');
  hue.setAttribute('aria-label', t('picker.color.hue'));
  hue.setAttribute('aria-valuemin', '0');
  hue.setAttribute('aria-valuemax', '360');
  const hueThumb = pickerEl('span', 'color-picker-thumb');
  hue.append(hueThumb);

  const row = pickerEl('div', 'color-picker-row');
  const swatch = pickerEl('span', 'color-picker-swatch');
  const field = pickerEl('input', 'color-picker-hex');
  field.type = 'text';
  field.spellcheck = false;
  field.maxLength = 7;
  field.setAttribute('aria-label', t('picker.color.hex'));
  row.append(swatch, field);
  root.append(area, hue, row);

  const paint = (fromField: boolean): void => {
    area.style.setProperty('--picker-hue', hsvToHex({ h: hsv.h, s: 1, v: 1 }));
    areaThumb.style.left = `${hsv.s * 100}%`;
    areaThumb.style.top = `${(1 - hsv.v) * 100}%`;
    hueThumb.style.left = `${(hsv.h / 360) * 100}%`;
    hue.setAttribute('aria-valuenow', String(Math.round(hsv.h)));
    area.setAttribute('aria-valuetext', hex);
    swatch.style.background = hex;
    if (!fromField) {
      field.value = hex;
    }
  };
  const change = (next: Hsv, fromField = false): void => {
    hsv = next;
    const nextHex = hsvToHex(next);
    const changed = nextHex !== hex;
    hex = nextHex;
    paint(fromField);
    if (changed) {
      options.onInput?.(hex);
    }
  };

  dragOn(area, (x, y) => change({ h: hsv.h, s: x, v: 1 - y }));
  dragOn(hue, (x) => change({ h: x * 360, s: hsv.s, v: hsv.v }));
  area.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 0.1 : 0.01;
    const delta = arrowDelta(event.key);
    if (delta !== null) {
      event.preventDefault();
      change({ h: hsv.h, s: clamp01(hsv.s + delta.x * step), v: clamp01(hsv.v - delta.y * step) });
    }
  });
  hue.addEventListener('keydown', (event) => {
    const delta = arrowDelta(event.key);
    if (delta !== null) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      change({ h: Math.min(360, Math.max(0, hsv.h + (delta.x - delta.y) * step)), s: hsv.s, v: hsv.v });
    }
  });
  field.addEventListener('input', () => {
    const typed = normalizeHex(field.value);
    if (typed !== null && field.value.replace('#', '').length === 6) {
      change(hexToHsv(typed), true);
    }
  });
  field.addEventListener('blur', () => {
    field.value = hex;
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    }
  });

  const commit = (): void => {
    if (done) {
      return;
    }
    done = true;
    close();
    options.onCommit(hex);
  };

  paint(false);
  const close = openPickerPopover(root, options.anchor, (reason) => {
    if (done) {
      return;
    }
    done = true;
    if (reason === 'outside') {
      options.onCommit(hex);
      return;
    }
    if (hex !== start) {
      options.onInput?.(start);
    }
    options.onCancel?.();
  }, deps.holdOverlay);
  area.focus();
  return () => {
    done = true;
    close();
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** An arrow key as a unit step (`y` down is positive), null for other keys. */
function arrowDelta(key: string): { x: number; y: number } | null {
  switch (key) {
    case 'ArrowLeft':
      return { x: -1, y: 0 };
    case 'ArrowRight':
      return { x: 1, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: -1 };
    case 'ArrowDown':
      return { x: 0, y: 1 };
    default:
      return null;
  }
}

/** Pointer drag on `target`, reported as 0–1 fractions of its box. */
function dragOn(target: HTMLElement, onMove: (x: number, y: number) => void): void {
  const report = (event: PointerEvent): void => {
    const box = target.getBoundingClientRect();
    const x = box.width > 0 ? clamp01((event.clientX - box.left) / box.width) : 0;
    const y = box.height > 0 ? clamp01((event.clientY - box.top) / box.height) : 0;
    onMove(x, y);
  };
  target.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    target.focus();
    target.setPointerCapture?.(event.pointerId);
    report(event);
    const move = (e: PointerEvent): void => report(e);
    const up = (): void => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  });
}
