// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { I18nPipe } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { VaultService } from '../../vault';
import { MemorySettings } from '../memory/memory-settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/** Settings, Pia, while she is switched off (ADR-0219): her switch, where her chats and her memory lie, and the way to other AI programs. */
@Component({
  selector: 'app-settings-pia-off',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  templateUrl: './settings-pia-off.html',
})
export class SettingsPiaOff {
  protected readonly settings = inject(SettingsService);
  protected readonly memory = inject(MemorySettings);
  protected readonly vault = inject(VaultService);
  protected readonly fault = signal('');
  protected readonly chatsDir = computed(() => this.vault.chatsDirOf(this.vault.activeVaultId()));
  protected readonly mcpOn = computed(() => this.settings.draft()?.mcp.enabled === true);

  constructor() {
    void this.memory.load();
  }

  protected async openChats(): Promise<void> {
    const vaultId = this.vault.activeVaultId();
    try {
      await (vaultId === null ? undefined : this.vault.revealPath(this.chatsDir(), vaultId));
      this.fault.set('');
    } catch (error) {
      this.fault.set(error instanceof Error ? error.message : String(error));
    }
  }
}
