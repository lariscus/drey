// i18n: catalog
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MCP_PORT_MAX, MCP_PORT_MIN, type McpKey } from '../../../../shared/app-config';
import { McpStatus } from '../../../../shared/ipc-api';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { SettingsService } from '../../services/settings.service';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsCard, type SettingsRowData } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';
import { SettingsMcpKeys } from './settings-mcp-keys';

const HIDDEN_KEY = '•'.repeat(12);

/**
 * "MCP" settings category (ADR-0021): the vault MCP server -- an enable
 * switch, the optional localhost HTTP endpoint + port, the optional
 * keys, one per program (`SettingsMcpKeys`), the "YOLO mode"
 * write-without-confirmation switch (off, and meant to stay off), and a
 * copy-paste client config snippet for the stdio bridge.
 *
 * Pure view over the self-saving draft; a save also (re)starts / stops the
 * HTTP endpoint in the main process, so the status line is re-read after
 * each one. Turning YOLO mode *on* asks first -- it takes effect at once.
 */
@Component({
  selector: 'app-settings-mcp',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsPane, SettingsCard, SettingsMcpKeys, I18nPipe],
  templateUrl: './settings-mcp.html',
  styleUrls: ['./settings-mcp.css'],
})
export class SettingsMcp {
  private readonly settings = inject(SettingsService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly t = this.i18n.facade.t;

  protected readonly mcp = computed(() => this.settings.draft()?.mcp ?? null);
  protected readonly status = signal<McpStatus | null>(null);
  /** The name of the key whose configuration was just copied, empty for one without a key. */
  protected readonly copied = signal<string | null>(null);
  /** The name of the key whose configuration is shown; the first one while none was chosen. */
  protected readonly chosen = signal<string | null>(null);
  /** The chosen key is readable in the configuration. */
  protected readonly showKey = signal(false);

  private readonly chosenKey = computed<McpKey | null>(() => {
    const keys = (this.mcp()?.keys ?? []).filter((entry) => entry.key !== '');
    return keys.find((entry) => entry.name === this.chosen()) ?? keys[0] ?? null;
  });
  protected readonly clientTitle = computed(() => {
    const name = this.chosenKey()?.name;
    return name === undefined ? this.i18n.t('settings.mcp.client') : this.i18n.t('settings.mcp.client_of', { name });
  });

  protected readonly rows = computed<readonly SettingsRowData[]>(() => {
    const mcp = this.mcp();
    const status = this.status();
    if (mcp === null) {
      return [];
    }
    const disabled = !mcp.enabled;
    return [
      {
        key: 'mcp.enabled', id: 'mcp-enabled', label: this.t('settings.mcp.enabled'),
        description: this.t('settings.mcp.enabled_desc'),
        toggle: { value: mcp.enabled, onChange: (enabled) => this.settings.patchMcp({ enabled }) },
      },
      {
        key: 'mcp.http', id: 'mcp-http', sub: true, label: this.t('settings.mcp.http'),
        description: this.t('settings.mcp.http_desc'),
        toggle: { value: mcp.httpEnabled, disabled, onChange: (httpEnabled) => this.settings.patchMcp({ httpEnabled }) },
      },
      {
        key: 'mcp.port', id: 'mcp-port', sub: true, label: this.t('settings.mcp.port'),
        description: status === null ? '' : status.httpListening ? this.t('settings.mcp.listening', { url: `http://127.0.0.1:${status.httpPort}/mcp` }) : this.t('settings.mcp.not_listening'),
        number: { value: mcp.httpPort, min: MCP_PORT_MIN, max: MCP_PORT_MAX, live: true, disabled, onChange: (httpPort, { value }) => void (value !== '' && Number.isInteger(httpPort) && this.settings.patchMcp({ httpPort })) },
      },
      {
        key: 'mcp.ask-key', id: 'mcp-ask-key', sub: true, label: this.t('settings.mcp.ask_key'),
        description: this.t('settings.mcp.ask_key_desc'),
        toggle: { value: mcp.askKey, disabled, title: disabled ? this.t('settings.mcp.ask_key_off_reason') : '', onChange: (askKey) => this.settings.patchMcp({ askKey }) },
      },
      {
        key: 'mcp.yolo', id: 'mcp-yolo', danger: true, label: this.t('settings.mcp.yolo'),
        description: this.t('settings.mcp.yolo_desc'),
        toggle: { value: mcp.yolo, disabled, onChange: (_on, box) => void this.onYoloChange(box) },
      },
    ];
  });

  constructor() {
    // The status follows the SAVED config; the endpoint takes a moment to
    // open or close, so look again shortly after every save.
    effect((onCleanup) => {
      this.settings.config();
      this.refreshStatus();
      const timer = setTimeout(() => this.refreshStatus(), 800);
      onCleanup(() => clearTimeout(timer));
    });
  }

  private refreshStatus(): void {
    void window.dreyApi?.getMcpStatus?.().then((s) => this.status.set(s));
  }

  /** The config block an external MCP client (Claude Desktop, …) pastes in. */
  private readonly clientSnippet = computed<string>(() => this.snippetWith(this.chosenKey()?.key));
  /** The same block as it stands on the page: the key as dots until it is shown. */
  protected readonly shownSnippet = computed<string>(() =>
    this.showKey() || this.chosenKey() === null ? this.clientSnippet() : this.snippetWith(HIDDEN_KEY),
  );

  private snippetWith(key: string | undefined): string {
    const port = this.mcp()?.httpPort ?? 4319;
    const bridge =
      this.status()?.stdioBridgePath ?? '<drey>/dist-electron/electron/mcp/stdio-bridge.js';
    return JSON.stringify(
      {
        mcpServers: {
          'drey-vault': {
            command: 'node',
            args: [bridge],
            env: { DREY_MCP_PORT: String(port), ...(key === undefined ? {} : { DREY_MCP_KEY: key }) },
          },
        },
      },
      null,
      2,
    );
  }

  /** Brings the configuration below a long list into view, no further than needed. */
  protected showConfiguration(): void {
    const block = (): Element | null => this.host.nativeElement.querySelector('[data-setting-key="mcp.client"]');
    afterNextRender({ read: () => block()?.scrollIntoView?.({ block: 'nearest' }) }, { injector: this.injector });
  }

  private async onYoloChange(box: HTMLInputElement): Promise<void> {
    const on = box.checked;
    if (on) {
      const confirmed = await this.dialogs.confirm({
        title: this.i18n.t('settings.mcp.yolo_confirm_title'),
        message: this.i18n.t('settings.mcp.yolo_confirm_message'),
        confirmLabel: this.i18n.t('settings.mcp.yolo_confirm_label'),
        danger: true,
      });
      if (!confirmed) {
        box.checked = false;
        return;
      }
    }
    this.settings.patchMcp({ yolo: on });
  }

  protected async copySnippet(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.clientSnippet());
      this.copied.set(this.chosenKey()?.name ?? '');
      setTimeout(() => this.copied.set(null), 1500);
    } catch {
      // Clipboard blocked -- the snippet is visible for a manual copy.
    }
  }
}
