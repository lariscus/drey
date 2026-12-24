/**
 * Hex ↔ HSV for the drawn colour picker (req-471). Pure; hue in degrees
 * 0–360, saturation and value 0–1, hex always `#rrggbb` lowercase.
 */

/** A colour in HSV. */
export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

const HEX6 = /^#?([0-9a-f]{6})$/i;
const HEX3 = /^#?([0-9a-f]{3})$/i;

/** `#rgb` / `#rrggbb` (the `#` optional) as `#rrggbb`, or null when not a hex colour. */
export function normalizeHex(input: string): string | null {
  const text = input.trim();
  const six = HEX6.exec(text);
  if (six !== null) {
    return `#${six[1]!.toLowerCase()}`;
  }
  const three = HEX3.exec(text);
  if (three !== null) {
    return `#${[...three[1]!.toLowerCase()].map((c) => c + c).join('')}`;
  }
  return null;
}

/** `#rrggbb` → HSV; a malformed value reads as black. */
export function hexToHsv(hex: string): Hsv {
  const value = normalizeHex(hex) ?? '#000000';
  const r = parseInt(value.slice(1, 3), 16) / 255;
  const g = parseInt(value.slice(3, 5), 16) / 255;
  const b = parseInt(value.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta > 0) {
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h *= 60;
    if (h < 0) {
      h += 360;
    }
  }
  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

/** HSV → `#rrggbb` (inputs clamped). */
export function hsvToHex(hsv: Hsv): string {
  const h = (((hsv.h % 360) + 360) % 360) / 60;
  const s = clamp01(hsv.s);
  const v = clamp01(hsv.v);
  const c = v * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  const byte = (channel: number): string =>
    Math.round((channel + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
