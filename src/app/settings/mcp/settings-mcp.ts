// i18n: catalog
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MCP_PORT_MAX, MCP_PORT_MIN } from '../../../../shared/app-config';
import { McpKeyChange, McpStatus } from '../../../../shared/ipc-api';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { SettingsService } from '../../services/settings.service';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';

const HIDDEN_KEY = '•'.repeat(12);

/**
 * "MCP" settings category (ADR-0021): the vault MCP server -- an enable
 * switch, the optional localhost HTTP endpoint + port, the optional key
 * programs must send (made and stored by main), the "YOLO mode"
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
  imports: [SettingsPane, SettingsCard, SettingsRow, I18nPipe],
  templateUrl: './settings-mcp.html',
  styleUrls: ['./settings-mcp.css'],
})
export class SettingsMcp {
  protected readonly settings = inject(SettingsService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);
  protected readonly portMin = MCP_PORT_MIN;
  protected readonly portMax = MCP_PORT_MAX;

  protected readonly mcp = computed(() => this.settings.draft()?.mcp ?? null);
  protected readonly status = signal<McpStatus | null>(null);
  protected readonly copied = signal(false);
  /** The key is readable, in its field and in the configuration below. */
  protected readonly showKey = signal(false);
  protected readonly keyFailed = signal(false);

  private readonly canStoreKey = computed(() => this.status()?.canStoreKey ?? true);
  protected readonly canAskKey = computed(() => this.canStoreKey() || this.mcp()?.askKey === true);
  /** Why the switch cannot be used now, or null. */
  protected readonly askKeyOff = computed<string | null>(() =>
    this.mcp()?.enabled !== true
      ? this.i18n.t('settings.mcp.ask_key_off_reason')
      : this.canAskKey()
        ? null
        : this.i18n.t('settings.mcp.key_unstorable'),
  );
  /** Why the key's field and its buttons cannot be used now, or null. */
  protected readonly keyOff = computed<string | null>(
    () => (this.mcp()?.askKey === true ? this.askKeyOff() : this.i18n.t('settings.mcp.key_off_reason')),
  );
  protected readonly newKeyOff = computed<string | null>(
    () => this.keyOff() ?? (this.canStoreKey() ? null : this.i18n.t('settings.mcp.key_unstorable')),
  );
  protected readonly keyMissing = computed(() => this.mcp()?.askKey === true && this.mcp()?.key === '');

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
  private readonly clientSnippet = computed<string>(() => this.snippetWith(this.mcp()?.key ?? ''));
  /** The same block as it stands on the page: the key as dots until it is shown. */
  protected readonly shownSnippet = computed<string>(() =>
    this.showKey() || this.keyMissing() ? this.clientSnippet() : this.snippetWith(HIDDEN_KEY),
  );

  private snippetWith(key: string): string {
    const port = this.mcp()?.httpPort ?? 4319;
    const bridge =
      this.status()?.stdioBridgePath ?? '<drey>/dist-electron/electron/mcp/stdio-bridge.js';
    return JSON.stringify(
      {
        mcpServers: {
          'drey-vault': {
            command: 'node',
            args: [bridge],
            env: { DREY_MCP_PORT: String(port), ...(this.mcp()?.askKey === true && key !== '' ? { DREY_MCP_KEY: key } : {}) },
          },
        },
      },
      null,
      2,
    );
  }

  protected onEnabledChange(on: boolean): void {
    this.settings.patchMcp({ enabled: on });
  }

  protected onHttpEnabledChange(on: boolean): void {
    this.settings.patchMcp({ httpEnabled: on });
  }

  protected onPortChange(value: string): void {
    const n = Number(value);
    if (Number.isInteger(n)) {
      this.settings.patchMcp({ httpPort: n });
    }
  }

  protected async onAskKeyChange(box: HTMLInputElement): Promise<void> {
    await this.changeKey(box.checked ? 'ask' : 'stop');
    // A change that failed leaves the setting as it was, which draws nothing again by itself.
    box.checked = this.mcp()?.askKey === true;
  }

  protected async onNewKey(): Promise<void> {
    const confirmed =
      this.keyMissing() ||
      (await this.dialogs.confirm({
        title: this.i18n.t('settings.mcp.key_new_title'),
        message: this.i18n.t('settings.mcp.key_new_message'),
        confirmLabel: this.i18n.t('settings.mcp.key_new'),
      }));
    if (confirmed) {
      await this.changeKey('new');
    }
  }

  /** Main makes and stores the key. */
  private async changeKey(change: McpKeyChange): Promise<void> {
    this.showKey.set(false);
    this.keyFailed.set(!(await this.settings.changeMcpKey(change)));
  }

  protected async onYoloChange(box: HTMLInputElement): Promise<void> {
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
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    } catch {
      // Clipboard blocked -- the snippet is visible for a manual copy.
    }
  }
}
