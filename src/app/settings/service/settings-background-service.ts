import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import type { McpStatus } from '../../../../shared/ipc-api';
import {
  HEAVY_SEATS_MAX,
  IDLE_MINUTES_MAX,
  SERVICE_PREF_DEFAULTS,
  SERVICE_STOPPED,
  parseQuietHours,
  wholeNumberIn,
  type ServiceAction,
  type StatusAction,
  type ServiceLogLevel,
  type ServicePrefs,
  type ServiceStatusReply,
} from '../../../../shared/service-settings';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { ServiceClient } from './service-client';
import {
  LOG_LEVEL_CHOICES,
  LOG_LEVEL_KEYS,
  SERVICE_ACTION_KEYS,
  componentRowsOf,
  statusActionsOf,
  statusLineOf,
  stoppedKeyOf,
  type ComponentRow,
  type RowText,
} from './service-model';
import { OverlayGuardDirective } from '../../services/overlay-guard.directive';

/** How often the page re-reads the service while it is open. */
const REFRESH_MS = 3000;

/** The preferences that are a whole number in a range: key, lowest, highest. */
const NUMBER_FIELDS = {
  idleMinutes: [1, IDLE_MINUTES_MAX],
  heavySeats: [1, HEAVY_SEATS_MAX],
} as const;

type NumberField = keyof typeof NUMBER_FIELDS;

/**
 * Settings → Background service (board 8c, req-165): the status of Drey
 * Service with its controls, the two switches, the idle span, the taskbar
 * icon, the components, the load and the logs, over Drey's side of the service
 * (`ServiceClient`); every change applies as
 * it is made, like every Settings page. Words come from the catalog
 * (`settings.service.*`).
 */
@Component({
  selector: 'app-settings-background-service',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, OverlayGuardDirective, SettingsCard, SettingsPane, SettingsRow],
  templateUrl: './settings-background-service.html',
  styleUrl: './settings-background-service.css',
})
export class SettingsBackgroundService {
  private readonly client = inject(ServiceClient);
  private readonly settings = inject(SettingsService);
  protected readonly i18n = inject(I18nService);

  protected readonly status = signal<ServiceStatusReply>(SERVICE_STOPPED);
  /** `null` until they are read; the page then draws the defaults, disabled. */
  private readonly stored = signal<ServicePrefs | null>(null);
  private readonly mcp = signal<McpStatus | null>(null);
  /** The control in flight (`status:restart`, `<component>:stop`, …): its buttons wait. */
  protected readonly busy = signal<string | null>(null);
  /** Why the last button of the status item did nothing. */
  protected readonly refused = signal<string | null>(null);
  /** The setting whose last change was not stored, and why. */
  private readonly unstored = signal<{ readonly field: keyof ServicePrefs; readonly reason: string } | null>(null);
  protected readonly levelMenu = signal(false);
  /** Fields whose last input was refused, marked until the next valid one. */
  protected readonly invalid = signal<ReadonlySet<string>>(new Set());

  protected readonly prefs = computed<ServicePrefs>(() => this.stored() ?? SERVICE_PREF_DEFAULTS);
  protected readonly unavailable = computed(() => this.stored() === null);
  protected readonly statusLine = computed(() => statusLineOf(this.status()));
  protected readonly statusActions = computed(() => statusActionsOf(this.status()));
  protected readonly stoppedKey = computed(() => stoppedKeyOf(this.status()));
  protected readonly rows = computed(() => componentRowsOf(this.status(), this.mcp()));
  /** Why a part is not connected, unless the last button has just said the same. */
  protected readonly unconnected = computed(() => (this.status().unconnected === this.refused() ? null : this.status().unconnected));
  protected readonly logFolder = computed(() => this.status().logFolder);

  protected readonly levels = LOG_LEVEL_CHOICES;
  protected readonly levelKeys = LOG_LEVEL_KEYS;
  protected readonly actionKeys = SERVICE_ACTION_KEYS;

  /** The looks on their way. */
  private looks = 0;

  constructor() {
    void this.refresh(true);
    const timer = setInterval(() => this.looks === 0 && void this.refresh(false), REFRESH_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected since(date: Date): string {
    return this.i18n.formatTime(date);
  }

  /** One look after the other: a slow answer is waited for, not asked for beside it. */
  private async refresh(withPrefs: boolean): Promise<void> {
    this.looks++;
    try {
      await this.look(withPrefs);
    } finally {
      this.looks--;
    }
  }

  private async look(withPrefs: boolean): Promise<void> {
    const [status, prefs, mcp] = await Promise.all([
      this.client.status(),
      withPrefs ? this.client.prefs() : null,
      window.dreyApi?.getMcpStatus?.().catch(() => null) ?? Promise.resolve(null),
    ]);
    this.status.set(status);
    if (withPrefs) {
      this.stored.set(prefs);
    }
    this.mcp.set(mcp);
  }

  /** `redraw` puts the control back to what holds: a value that did not change is not drawn again by itself. */
  private async store(field: keyof ServicePrefs, patch: Partial<ServicePrefs>, redraw: () => void = () => undefined): Promise<void> {
    this.unstored.set(null);
    const { prefs, error } = await this.client.setPrefs(patch);
    this.stored.set(prefs);
    if (error !== null) {
      this.unstored.set({ field, reason: error });
      redraw();
    }
  }

  /** Why the last change of the setting was not stored, or null. */
  protected notStored(field: keyof ServicePrefs): string | null {
    const last = this.unstored();
    return last?.field === field ? last.reason : null;
  }

  protected toggle(key: 'enabled' | 'autostart' | 'lowPriority', input: HTMLInputElement): void {
    const patch = key === 'enabled' && !input.checked ? { enabled: false, autostart: false } : { [key]: input.checked };
    void this.store(key, patch, () => (input.checked = this.prefs()[key]));
  }

  protected setTray(shown: boolean): void {
    void this.store('trayIcon', { trayIcon: shown });
  }

  /** A whole-number field, committed when it is left or Enter is pressed; a refused value goes back to the stored one. */
  protected commitNumber(field: NumberField, input: HTMLInputElement): void {
    const [min, max] = NUMBER_FIELDS[field];
    const value = wholeNumberIn(input.value, min, max);
    if (value === null) {
      this.mark(field, true);
      input.value = String(this.prefs()[field]);
      return;
    }
    this.mark(field, false);
    void this.store(field, { [field]: value }, () => (input.value = String(this.prefs()[field])));
  }

  protected commitQuiet(input: HTMLInputElement): void {
    const value = parseQuietHours(input.value);
    if (value === null) {
      this.mark('quietHours', true);
      input.value = this.prefs().quietHours;
      return;
    }
    this.mark('quietHours', false);
    input.value = value;
    void this.store('quietHours', { quietHours: value }, () => (input.value = this.prefs().quietHours));
  }

  private mark(field: string, bad: boolean): void {
    this.invalid.update((set) => {
      const next = new Set(set);
      if (bad) {
        next.add(field);
      } else {
        next.delete(field);
      }
      return next;
    });
  }

  protected pickLevel(level: ServiceLogLevel): void {
    this.levelMenu.set(false);
    void this.store('logLevel', { logLevel: level });
  }

  protected openLogFolder(): void {
    void this.client.openLogFolder();
  }

  /** Open Drey Service… (its window, req-165), Restart or Stop (or Start) of the whole service, from the status item. */
  protected serviceAction(action: StatusAction): void {
    if (action === 'open') {
      void this.run('status:open', () => this.client.control({ target: 'window', action: 'open' }));
      return;
    }
    this.refused.set(null);
    void this.run(`status:${action}`, async () => {
      const reply = await this.client.control({ target: 'service', action });
      this.refused.set(reply.ok ? null : (reply.error ?? null));
      return reply;
    });
  }

  /** A component's button: the service has its components act, Drey's MCP server follows its setting. */
  protected rowAction(row: ComponentRow, action: ServiceAction): void {
    void this.run(`${row.id}:${action}`, () => (row.route === 'mcp' ? this.switchMcp(action) : this.client.control({ target: 'component', name: row.id, action })));
  }

  /** A part's words as they are, the page's own from the catalog. */
  protected textOf(text: RowText | null): string {
    return text === null || typeof text === 'string' ? (text ?? '') : this.i18n.t(text.key, text.params);
  }

  /** Drey's own MCP server for other programs stays in Drey (req-167 gave the workers the service's): its switch is the `mcp` setting. */
  private async switchMcp(action: ServiceAction): Promise<{ ok: boolean }> {
    if (action !== 'start') {
      this.settings.patchMcp({ enabled: false });
      await this.settings.flush();
    }
    if (action !== 'stop') {
      this.settings.patchMcp({ enabled: true, httpEnabled: true });
      await this.settings.flush();
    }
    return { ok: true };
  }

  private async run(key: string, call: () => Promise<{ ok: boolean }>): Promise<void> {
    if (this.busy() !== null) {
      return;
    }
    this.busy.set(key);
    try {
      await call();
    } finally {
      this.busy.set(null);
      await this.refresh(true);
    }
  }
}
