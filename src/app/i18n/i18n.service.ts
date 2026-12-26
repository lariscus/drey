/**
 * The renderer's binding of the message catalog (ADR-0091): one Angular
 * injectable over `shared/i18n`'s facade. Components and services inject
 * it and call `t(key, params)`; templates use the `t` pipe beside it. The
 * plugin host hands the same instance to plugins as `api.i18n`, so a
 * missing key is reported once per renderer, wherever it was asked for.
 * In a dev build the report is a console warning; a production build
 * shows the key and stays quiet.
 */
import { Injectable, isDevMode, signal } from '@angular/core';
import {
  DEFAULT_LOCALE,
  createI18n,
  i18n,
  silentMissingKey,
  warnMissingKey,
  withOwnedNames,
  type CurrencyRange,
  type DateStyle,
  type I18n,
  type I18nInstance,
  type MessageKey,
  type MessageParams,
  type StandingNames,
  type SupportedLocale,
} from '../../../shared/i18n';

/** req-724: where the renderer keeps the standing names between starts, so the first paint already says them. */
const NAMES_KEY = 'drey.i18n.names';

/** The names of the last start and the plugin that set them; an entry without a plugin is from an older Drey. */
interface StoredNames {
  readonly owner: string | null;
  readonly names: StandingNames;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function storedNames(): StoredNames {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(NAMES_KEY) ?? '{}');
    if (isRecord(parsed) && typeof parsed['owner'] === 'string' && isRecord(parsed['names'])) {
      return { owner: parsed['owner'], names: parsed['names'] as StandingNames };
    }
    return { owner: null, names: isRecord(parsed) ? (parsed as StandingNames) : {} };
  } catch {
    return { owner: null, names: {} };
  }
}

@Injectable({ providedIn: 'root' })
export class I18nService implements I18n {
  private readonly impl: I18nInstance = createI18n({
    locale: DEFAULT_LOCALE,
    catalog: i18n.catalog(),
    onMissing: isDevMode() ? warnMissingKey : silentMissingKey,
  });

  /** The plugin whose names the last start left; null once settled, or when none is known. */
  private readonly stored = storedNames();

  private readonly namesInForce = signal(this.impl.names());

  constructor() {
    this.setNames(this.stored.names);
  }

  private setNames(names: StandingNames): void {
    this.impl.setNames(names);
    this.namesInForce.set(this.impl.names());
  }

  /** The names the owner chose; a plugin's name wins while it runs. */
  setOwnerNames(names: StandingNames): void {
    this.impl.setDefaultNames(names);
    this.namesInForce.set(this.impl.names());
  }

  /** Whether a plugin named `slot`, so that the owner's own name is not in force. */
  isNamedByPlugin(slot: string): boolean {
    this.namesInForce();
    return this.impl.isNameSet(slot);
  }

  /**
   * What a plugin gets as `api.i18n`: the same instance. The names it sets (req-724, `{pia}`) hold while it runs and
   * are kept with its id, so the next start paints them at once.
   */
  pluginFacade(pluginId: string, track: (letGo: () => void) => unknown): I18nInstance {
    const named = { ...this.impl, setNames: (names: StandingNames) => this.setNames(names) };
    return withOwnedNames(named, track, (names) => {
      this.setNames(names);
      try {
        localStorage.setItem(NAMES_KEY, JSON.stringify({ owner: pluginId, names: this.impl.names() }));
      } catch {
        // No storage (a sandboxed test): the names hold for this run.
      }
    });
  }

  /** After the plugins started: names kept from a plugin that does not run any more are forgotten. */
  settleNames(isRunning: (pluginId: string) => boolean): void {
    if (this.stored.owner !== null && isRunning(this.stored.owner)) {
      return;
    }
    if (storedNames().owner !== this.stored.owner) {
      return; // another plugin set its names at this start
    }
    this.setNames(Object.fromEntries(Object.keys(this.stored.names).map((slot) => [slot, null])));
    try {
      localStorage.removeItem(NAMES_KEY);
    } catch {
      // No storage: nothing was kept.
    }
  }

  /** The standing names in force, as a signal: a name can change while Drey runs. */
  names(): Readonly<Record<string, string>> {
    return this.namesInForce();
  }

  get locale(): SupportedLocale {
    return this.impl.locale;
  }

  t(key: MessageKey, params?: MessageParams): string {
    return this.impl.t(key, params);
  }

  lookup(key: string, params?: MessageParams): string {
    return this.impl.lookup(key, params);
  }

  has(key: string): boolean {
    return this.impl.has(key);
  }

  formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
    return this.impl.formatNumber(value, options);
  }

  formatCurrency(amount: number, currency?: string): string {
    return this.impl.formatCurrency(amount, currency);
  }

  currencyRange(low: number, high: number, currency?: string): CurrencyRange {
    return this.impl.currencyRange(low, high, currency);
  }

  formatDuration(ms: number): string {
    return this.impl.formatDuration(ms);
  }

  formatDate(date: Date, style?: DateStyle): string {
    return this.impl.formatDate(date, style);
  }

  formatTime(date: Date): string {
    return this.impl.formatTime(date);
  }

  formatDateTime(date: Date): string {
    return this.impl.formatDateTime(date);
  }

  formatDayDate(date: Date, now?: Date): string {
    return this.impl.formatDayDate(date, now);
  }

  formatRelative(date: Date, now?: Date): string {
    return this.impl.formatRelative(date, now);
  }

  /** The facade itself, for the host's own parts and its catalogs; a plugin gets {@link pluginFacade}. */
  get facade(): I18nInstance {
    return this.impl;
  }
}
