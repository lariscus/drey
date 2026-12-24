/** English messages come from the plugin package. Older hosts use the same source as a bundled fallback. */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import FALLBACK from '../strings.en.json';

export type StringKey = keyof typeof FALLBACK;
export type Translate = (key: StringKey, params?: Readonly<Record<string, string | number>>) => string;

/** `{name}` placeholders only; the plugin's strings use no plural or select. */
export function fill(template: string, params?: Readonly<Record<string, string | number>>): string {
  return params === undefined ? template : template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

/** req-724: the catalog names who answers as `{pia}`; a host that lacks the key lacks the name too. */
const FALLBACK_NAMES = { pia: 'Assistant' };

export function makeTranslate(api: DreyPluginApi): Translate {
  return (key, params) => (api.i18n.has(key) ? api.i18n.lookup(key, params) : fill(FALLBACK[key], { ...FALLBACK_NAMES, ...params }));
}
