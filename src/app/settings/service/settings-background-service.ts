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
import { SettingsCard, SettingsRow, type SettingsRowData, type SettingsRowLine, type SettingsRowText } from '../settings-card/settings-card';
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

/** The most a whole-number field takes; the least is 1. */
const NUMBER_FIELDS = { idleMinutes: IDLE_MINUTES_MAX, heavySeats: HEAVY_SEATS_MAX } as const;

type NumberField = keyof typeof NUMBER_FIELDS;

const SWITCHES = {
  enabled: { key: 'service.enabled', id: 'service-enabled' },
  autostart: { key: 'service.autostart', id: 'service-autostart' },
  lowPriority: { key: 'service.load.low', id: 'service-low' },
} as const;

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
  private readonly i18n = inject(I18nService);
  private readonly t = this.i18n.facade.t;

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
  private readonly invalid = signal<readonly string[]>([]);

  protected readonly prefs = computed<ServicePrefs>(() => this.stored() ?? SERVICE_PREF_DEFAULTS);
  protected readonly unavailable = computed(() => this.stored() === null);
  protected readonly statusLine = computed(() => statusLineOf(this.status()));
  protected readonly statusActions = computed(() => statusActionsOf(this.status()));
  protected readonly stoppedKey = computed(() => stoppedKeyOf(this.status()));
  /** Why a part is not connected, unless the last button has just said the same. */
  protected readonly unconnected = computed(() => (this.status().unconnected === this.refused() ? null : this.status().unconnected));

  protected readonly levels = LOG_LEVEL_CHOICES;
  protected readonly levelKeys = LOG_LEVEL_KEYS;
  protected readonly actionKeys = SERVICE_ACTION_KEYS;

  protected readonly serviceRows = computed<readonly SettingsRowData[]>(() => [
    this.switchRow('enabled', this.t('settings.service.enabled.name'), this.t('settings.service.enabled.desc')),
    this.switchRow('autostart', this.t('settings.service.autostart.name'), this.t('settings.service.autostart.desc'), !this.prefs().enabled),
    {
      key: 'service.idle', id: 'service-idle', label: this.t('settings.service.idle.name'),
      description: this.status().stays ?? this.t('settings.service.idle.desc'),
      lines: this.notStored('idleMinutes'),
      text: this.numberField('idleMinutes'),
      value: this.t('settings.service.idle.unit', { minutes: this.prefs().idleMinutes }),
    },
    {
      key: 'service.tray', label: this.t('settings.service.tray.name'),
      lines: this.notStored('trayIcon'),
      value: this.t(this.prefs().trayIcon ? 'settings.service.tray.shown' : 'settings.service.tray.hidden'),
      buttons: [{
        label: this.t(this.prefs().trayIcon ? 'settings.service.tray.hide' : 'settings.service.tray.show'),
        disabled: this.unavailable(),
        onClick: () => void this.store('trayIcon', { trayIcon: !this.prefs().trayIcon }),
      }],
    },
  ]);

  protected readonly componentRows = computed<readonly SettingsRowData[]>(() =>
    componentRowsOf(this.status(), this.mcp()).map((row) => ({
      key: `service.component.${row.id}`, label: this.textOf(row.name),
      description: this.textOf(row.description),
      value: this.textOf(row.state),
      buttons: row.actions.map((action) => ({ label: this.t(SERVICE_ACTION_KEYS[action]), disabled: this.busy() !== null, onClick: () => this.rowAction(row, action) })),
    })),
  );

  protected readonly loadRows = computed<readonly SettingsRowData[]>(() => [
    {
      key: 'service.load.seats', id: 'service-seats', label: this.t('settings.service.load.seats.name'),
      description: this.t('settings.service.load.seats.desc'),
      lines: this.notStored('heavySeats'),
      text: this.numberField('heavySeats'),
      value: this.t('settings.service.load.seats.unit'),
    },
    this.switchRow('lowPriority', this.t('settings.service.load.low.name')),
    {
      key: 'service.load.quiet', id: 'service-quiet', label: this.t('settings.service.load.quiet.name'),
      description: this.t('settings.service.load.quiet.desc'),
      lines: this.notStored('quietHours'),
      text: { value: this.prefs().quietHours, marked: this.invalid().includes('quietHours'), disabled: this.unavailable(), onChange: (_text, field) => this.commit('quietHours', field) },
    },
  ]);

  protected readonly logFolderRow = computed<SettingsRowData>(() => ({
    key: 'service.logs.folder', label: this.t('settings.service.logs.folder.name'),
    description: this.t('settings.service.logs.folder.desc'),
    value: this.status().logFolder,
    buttons: [{ label: this.t('settings.service.logs.folder.open'), disabled: this.status().logFolder === '', onClick: () => void this.client.openLogFolder() }],
  }));

  private switchRow(field: keyof typeof SWITCHES, label: string, description?: string, off = false): SettingsRowData {
    return {
      ...SWITCHES[field], label, description,
      lines: this.notStored(field),
      toggle: { value: this.prefs()[field], disabled: this.unavailable() || off, onChange: (_on, input) => this.toggle(field, input) },
    };
  }

  private numberField(field: NumberField): SettingsRowText {
    return { value: String(this.prefs()[field]), short: true, marked: this.invalid().includes(field), disabled: this.unavailable(), onChange: (_text, input) => this.commit(field, input) };
  }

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

  /** Why the last change of the setting was not stored. */
  protected notStored(field: keyof ServicePrefs): readonly SettingsRowLine[] {
    const last = this.unstored();
    return last?.field === field ? [{ text: this.t('settings.service.not_stored', { reason: last.reason }), role: 'status' }] : [];
  }

  private toggle(key: keyof typeof SWITCHES, input: HTMLInputElement): void {
    const patch = key === 'enabled' && !input.checked ? { enabled: false, autostart: false } : { [key]: input.checked };
    void this.store(key, patch, () => (input.checked = this.prefs()[key]));
  }

  /** A typed field, committed when it is left or Enter is pressed; a refused value goes back to the stored one. */
  private commit(field: NumberField | 'quietHours', input: HTMLInputElement): void {
    const value = field === 'quietHours' ? parseQuietHours(input.value) : wholeNumberIn(input.value, 1, NUMBER_FIELDS[field]);
    const redraw = (): void => void (input.value = String(this.prefs()[field]));
    this.invalid.update((fields) => [...fields.filter((one) => one !== field), ...(value === null ? [field] : [])]);
    if (value === null) {
      redraw();
      return;
    }
    input.value = String(value);
    void this.store(field, { [field]: value }, redraw);
  }

  protected pickLevel(level: ServiceLogLevel): void {
    this.levelMenu.set(false);
    void this.store('logLevel', { logLevel: level });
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
  private rowAction(row: ComponentRow, action: ServiceAction): void {
    void this.run(`${row.id}:${action}`, () => (row.route === 'mcp' ? this.switchMcp(action) : this.client.control({ target: 'component', name: row.id, action })));
  }

  /** A part's words as they are, the page's own from the catalog. */
  private textOf(text: RowText | null): string {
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
