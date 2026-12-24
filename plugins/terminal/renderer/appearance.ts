import type { DreyPluginApi, TerminalAppearance } from '../../../shared/plugin-api/renderer';
import { TERMINAL_SETTINGS } from '../shared/settings-keys';

export const FONT_SIZE_RANGE = { min: 8, max: 32 } as const;
export const SCROLLBACK_RANGE = { min: 0, max: 100_000 } as const;
export const CURSOR_STYLES = ['block', 'bar', 'underline'] as const;

function inRange(value: unknown, range: { min: number; max: number }): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, Math.round(value))) : undefined;
}

/** Untrusted config → the appearance; what is missing or malformed is left to the seam's default. */
export function readAppearance(raw: Readonly<Record<string, unknown>>): TerminalAppearance {
  const family = raw[TERMINAL_SETTINGS.fontFamily];
  const size = inRange(raw[TERMINAL_SETTINGS.fontSize], FONT_SIZE_RANGE);
  const cursor = raw[TERMINAL_SETTINGS.cursorStyle];
  const blink = raw[TERMINAL_SETTINGS.cursorBlink];
  const scrollback = inRange(raw[TERMINAL_SETTINGS.scrollback], SCROLLBACK_RANGE);
  return {
    ...(typeof family === 'string' && family.trim() !== '' ? { fontFamily: family.trim().slice(0, 200) } : {}),
    ...(size !== undefined ? { fontSize: size } : {}),
    ...(CURSOR_STYLES.includes(cursor as never) ? { cursorStyle: cursor as TerminalAppearance['cursorStyle'] } : {}),
    ...(typeof blink === 'boolean' ? { cursorBlink: blink } : {}),
    ...(scrollback !== undefined ? { scrollback } : {}),
  };
}

/** The appearance as the plugin config holds it now. */
export async function loadAppearance(api: DreyPluginApi): Promise<TerminalAppearance> {
  const keys = [TERMINAL_SETTINGS.fontFamily, TERMINAL_SETTINGS.fontSize, TERMINAL_SETTINGS.cursorStyle, TERMINAL_SETTINGS.cursorBlink, TERMINAL_SETTINGS.scrollback];
  const values = await Promise.all(keys.map((key) => api.settings.get<unknown>(key)));
  return readAppearance(Object.fromEntries(keys.map((key, index) => [key, values[index]])));
}
