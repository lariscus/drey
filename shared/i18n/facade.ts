/**
 * The `t(key, params)` facade over one ICU runtime (ADR-0091):
 * `intl-messageformat` compiles a message the first time it is asked for
 * and the compiled form is kept per key, so a label in a list costs one
 * parse. A missing key, or a message whose placeholders the call did not
 * fill, never throws into the UI: the key itself comes back (visible, so
 * it is found in a screenshot) and the reporter hears about it once.
 */
import { IntlMessageFormat } from 'intl-messageformat';
import type { Catalog, MessageKey, SupportedLocale } from './catalog';
import {
  currencyRange,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDayDate,
  formatDuration,
  formatNumber,
  formatRelative,
  formatTime,
} from './intl';
import { DEFAULT_STANDING_NAMES, type I18n, type MessageParams, type MissingKeyReporter, type StandingNames } from './types';

export interface I18nOptions {
  readonly locale: SupportedLocale;
  readonly catalog: Catalog;
  /**
   * Hears every key that is missing or failed to format, once per key.
   * Default: a `console.warn`. A production binding passes a no-op; a
   * test passes a spy.
   */
  readonly onMissing?: MissingKeyReporter;
}

/** The default reporter: one console warning per key. */
export const warnMissingKey: MissingKeyReporter = (key, error) => {
  if (error === undefined) {
    console.warn(`[i18n] no message for "${key}"`);
  } else {
    console.warn(`[i18n] message "${key}" failed to format`, error);
  }
};

/** A reporter that says nothing — for packaged runs. */
export const silentMissingKey: MissingKeyReporter = () => undefined;

/**
 * The facade an instance of which every runtime binding wraps. Also
 * exposes `setMissingKeyReporter` so a runtime can decide after
 * construction whether it is a dev or a packaged run.
 */
export interface I18nInstance extends I18n {
  setMissingKeyReporter(reporter: MissingKeyReporter): void;
  registerCatalog(owner: string, messages: Catalog): void;
  unregisterCatalog(owner: string): void;
  catalog(): Catalog;
  /** req-724: sets standing names (`{pia}`); a blank value returns that name to its default. A call's own params win. */
  setNames(names: StandingNames): void;
  /** The names the owner chose. One stands in place of the shipped name, and gives way to one `setNames` set. Blank: the shipped name. */
  setDefaultNames(names: StandingNames): void;
  /** Whether `setNames` set this name, so that the owner's own choice is not in force. */
  isNameSet(slot: string): boolean;
  /** The standing names as they are now. */
  names(): Readonly<Record<string, string>>;
}

export function createI18n(options: I18nOptions): I18nInstance {
  const { locale, catalog } = options;
  let report: MissingKeyReporter = options.onMissing ?? warnMissingKey;
  const compiled = new Map<string, IntlMessageFormat>();
  const extensions = new Map<string, Catalog>();
  const extensionMessages = new Map<string, string>();
  const reported = new Set<string>();
  let names: Readonly<Record<string, string>> = DEFAULT_STANDING_NAMES;
  const chosen = new Map<string, string>();
  const set = new Map<string, string>();

  const take = (into: Map<string, string>, next: StandingNames): void => {
    for (const [slot, value] of Object.entries(next)) {
      const text = typeof value === 'string' ? value.trim() : '';
      if (text === '') {
        into.delete(slot);
      } else {
        into.set(slot, text);
      }
    }
    names = { ...DEFAULT_STANDING_NAMES, ...Object.fromEntries(chosen), ...Object.fromEntries(set) };
  };

  const reportOnce = (key: string, error?: unknown): void => {
    if (reported.has(key)) {
      return;
    }
    reported.add(key);
    if (error === undefined) {
      report(key);
    } else {
      report(key, error);
    }
  };

  const lookup = (key: string, params?: MessageParams): string => {
    const source = extensionMessages.get(key) ?? (Object.hasOwn(catalog, key) ? catalog[key] : undefined);
    if (source === undefined) {
      reportOnce(key);
      return key;
    }
    try {
      let format = compiled.get(key);
      if (format === undefined) {
        format = new IntlMessageFormat(source, locale);
        compiled.set(key, format);
      }
      const result = format.format(params === undefined ? names : { ...names, ...params });
      return Array.isArray(result) ? result.map(String).join('') : String(result);
    } catch (error) {
      reportOnce(key, error);
      return key;
    }
  };

  const unregisterCatalog = (owner: string): void => {
    const previous = extensions.get(owner);
    if (previous === undefined) return;
    for (const key of Object.keys(previous)) {
      extensionMessages.delete(key);
      compiled.delete(key);
      reported.delete(key);
    }
    extensions.delete(owner);
  };

  return {
    locale,
    registerCatalog: (owner, messages) => {
      const previous = extensions.get(owner);
      for (const key of Object.keys(messages)) {
        if (Object.hasOwn(catalog, key) || (extensionMessages.has(key) && !Object.hasOwn(previous ?? {}, key))) {
          throw new Error("Duplicate message key: " + key);
        }
      }
      unregisterCatalog(owner);
      extensions.set(owner, { ...messages });
      for (const [key, source] of Object.entries(messages)) {
        reported.delete(key);
        extensionMessages.set(key, source);
      }
    },
    unregisterCatalog,
    catalog: () => ({ ...catalog, ...Object.fromEntries(extensionMessages) }),
    t: (key: MessageKey, params?: MessageParams) => lookup(key, params),
    lookup,
    has: (key) => extensionMessages.has(key) || Object.hasOwn(catalog, key),
    formatNumber: (value, numberOptions) => formatNumber(locale, value, numberOptions),
    formatCurrency: (amount, currency) => formatCurrency(locale, amount, currency),
    currencyRange: (low, high, currency) => currencyRange(locale, low, high, currency),
    formatDuration: (ms) => formatDuration(locale, ms),
    formatDate: (date, style) => formatDate(locale, date, style),
    formatTime: (date) => formatTime(locale, date),
    formatDateTime: (date) => formatDateTime(locale, date),
    formatDayDate: (date, now) => formatDayDate(locale, date, now),
    formatRelative: (date, now) => formatRelative(locale, date, now),
    setMissingKeyReporter: (reporter) => {
      report = reporter;
    },
    setNames: (next) => take(set, next),
    setDefaultNames: (next) => take(chosen, next),
    isNameSet: (slot) => set.has(slot),
    names: () => names,
  };
}
