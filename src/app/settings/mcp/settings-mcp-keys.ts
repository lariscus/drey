// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, input, model, output, signal } from '@angular/core';
import type { McpKey } from '../../../../shared/app-config';
import { MCP_KEY_NAME_MAX, mcpKeyName, mcpKeyNameProblem } from '../../../../shared/config/mcp-keys';
import type { McpKeyChange } from '../../../../shared/ipc-api';
import { I18nPipe, I18nService } from '../../i18n';
import { ConfirmDialogService } from '../../services/confirm-dialog.service';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

interface KeyRow {
  readonly name: string;
  /** When it was last used, or that it cannot be read. */
  readonly line: string;
  readonly unreadable: boolean;
  /** Why it cannot be copied or shown; empty when it can. */
  readonly reason: string;
}

/**
 * The keys of Drey's MCP server, one row per program, and the row that adds one. Main makes and stores them; the page
 * asks before one is replaced or removed. The configuration below the list belongs to the chosen key.
 */
@Component({
  selector: 'app-settings-mcp-keys',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsCard, SettingsRow, I18nPipe],
  templateUrl: './settings-mcp-keys.html',
  styleUrl: './settings-mcp-keys.css',
})
export class SettingsMcpKeys {
  private readonly settings = inject(SettingsService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly i18n = inject(I18nService);
  protected readonly nameMax = MCP_KEY_NAME_MAX;

  /** Whether this computer can store a key encrypted. */
  readonly canStore = input(true);
  /** The name of the key whose configuration was just copied. */
  readonly copied = input<string | null>(null);
  readonly chosen = model<string | null>(null);
  readonly shown = model(false);
  /** The configuration of the chosen key is to be copied. */
  readonly copy = output();
  /** The configuration of the chosen key is to be seen: it was just added or shown. */
  readonly look = output();

  private readonly keys = computed<readonly McpKey[]>(() => this.settings.draft()?.mcp.keys ?? []);
  protected readonly asked = computed(() => this.settings.draft()?.mcp.askKey === true);
  protected readonly rows = computed<KeyRow[]>(() => this.keys().map((entry) => this.rowOf(entry)));
  protected readonly unstorable = computed(() => (this.canStore() ? '' : this.i18n.t('settings.mcp.key_unstorable')));

  protected readonly typed = signal('');
  protected readonly failed = signal(false);
  protected readonly problem = computed(() => mcpKeyNameProblem(mcpKeyName(this.typed()), this.keys()));
  /** Why no key can be added now, or null. */
  protected readonly addOff = computed<string | null>(() => {
    if (!this.canStore()) {
      return this.unstorable();
    }
    const problem = this.problem();
    return problem === null ? null : this.i18n.t(problem === 'taken' ? 'settings.mcp.key_add_taken' : 'settings.mcp.key_add_empty');
  });
  protected readonly addLine = computed(() => {
    if (this.failed()) {
      return this.i18n.t('settings.mcp.key_failed');
    }
    return this.unstorable() || this.i18n.t(this.problem() === 'taken' ? 'settings.mcp.key_add_taken' : 'settings.mcp.key_add_desc');
  });

  protected isShown(name: string): boolean {
    return this.shown() && this.chosen() === name;
  }

  protected onType(value: string): void {
    this.failed.set(false);
    this.typed.set(value);
  }

  protected onCopy(name: string): void {
    this.choose(name, this.isShown(name));
    this.copy.emit();
  }

  protected onShow(name: string): void {
    this.choose(name, !this.isShown(name));
    if (this.shown()) {
      this.look.emit();
    }
  }

  protected async onAdd(): Promise<void> {
    if (this.addOff() !== null) {
      return;
    }
    const name = mcpKeyName(this.typed());
    if (await this.change({ op: 'add', name })) {
      this.typed.set('');
      this.choose(name, false);
      this.look.emit();
    }
  }

  protected async onRenew(name: string): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: this.i18n.t('settings.mcp.key_new_title', { name }),
      message: this.i18n.t('settings.mcp.key_new_message', { name }),
      confirmLabel: this.i18n.t('settings.mcp.key_new'),
    });
    if (confirmed && (await this.change({ op: 'renew', name }))) {
      this.choose(name, false);
    }
  }

  protected async onRemove(name: string): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: this.i18n.t('settings.mcp.key_remove_title', { name }),
      message: this.i18n.t('settings.mcp.key_remove_message', { name }),
      confirmLabel: this.i18n.t('settings.mcp.key_remove'),
      danger: true,
    });
    if (confirmed && (await this.change({ op: 'remove', name })) && this.chosen() === name) {
      this.choose(null, false);
    }
  }

  private choose(name: string | null, shown: boolean): void {
    this.chosen.set(name);
    this.shown.set(shown);
  }

  private async change(change: McpKeyChange): Promise<boolean> {
    const changed = await this.settings.changeMcpKey(change);
    this.failed.set(!changed);
    return changed;
  }

  private rowOf({ name, key, lastUsed }: McpKey): KeyRow {
    if (key === '') {
      return { name, line: this.i18n.t('settings.mcp.key_unreadable'), unreadable: true, reason: this.i18n.t('settings.mcp.key_unreadable_reason') };
    }
    const line = lastUsed === null ? this.i18n.t('settings.mcp.key_unused') : this.i18n.t('settings.mcp.key_used', { day: this.dayText(lastUsed) });
    return { name, line, unreadable: false, reason: '' };
  }

  private dayText(day: string): string {
    const [year, month, date] = day.split('-').map(Number);
    return this.i18n.formatDate(new Date(year, month - 1, date));
  }
}
