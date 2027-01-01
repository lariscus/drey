// i18n: catalog
import type { I18n } from '../../../../shared/i18n';
import type { SettingsService } from '../../services/settings.service';
import type { SettingsRowData } from '../settings-card/settings-card';

/** One switch for each folder a link may fall back to (req-602); the choice is this device's. */
export function linkFallbackRows(folders: readonly { readonly id: string; readonly name: string }[], settings: SettingsService, t: I18n['t']): readonly SettingsRowData[] {
  const chosen = (): readonly string[] => settings.draft()?.vault.linkFallbackVaults ?? [];
  return folders.map(({ id, name }) => ({
    id: `vault-fallback-${id}`, label: t('settings.vault.fallback', { name }),
    description: t('settings.vault.fallback_desc', { name }),
    toggle: { value: chosen().includes(id), onChange: (on) => settings.patchVault({ linkFallbackVaults: [...chosen().filter((one) => one !== id), ...(on ? [id] : [])] }) },
  }));
}
