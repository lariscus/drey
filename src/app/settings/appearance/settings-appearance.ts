// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  ACCENT_PRESETS,
  EDITOR_FONT_FAMILIES,
  EDITOR_TEXT_SIZES,
  THEME_ACCENT,
  resolveAccentHex,
} from '../../../../shared/app-config';
import { THEME_CATALOG } from '../../editor/themes/theme-catalog';
import { I18nPipe } from '../../i18n';
import { PickerService } from '../../pickers';
import { PlantUmlService } from '../../services/plantuml.service';
import { SettingsService } from '../../services/settings.service';
import { Icon } from '../../icons/icon';
import { ThemeService } from '../../services/theme.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';

@Component({
  selector: 'app-settings-appearance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsPane, SettingsCard, SettingsRow, I18nPipe, Icon],
  templateUrl: './settings-appearance.html',
  styleUrls: ['./settings-appearance.css'],
})
export class SettingsAppearance {
  protected readonly settings = inject(SettingsService);
  private readonly pickers = inject(PickerService);
  private readonly theme = inject(ThemeService);
  private readonly plantUml = inject(PlantUmlService);

  /** req-654c: where Java and the jar were found under the saved paths (Diagrams card). */
  protected readonly plantUmlStatus = signal<'ready' | 'no_java' | 'no_jar' | null>(null);

  constructor() {
    void this.refreshPlantUml();
  }
  protected readonly fontFamilies = EDITOR_FONT_FAMILIES;
  protected readonly textSizes = EDITOR_TEXT_SIZES;
  protected readonly accents = ACCENT_PRESETS;
  protected readonly themeAccent = THEME_ACCENT;

  /** Settings -> Appearance -> Tabs (req-627): replace the tab an open leaves, or a new tab each time. */
  protected readonly openModes = [
    { id: 'replace', labelKey: 'settings.tabs.open_current' },
    { id: 'new-tab', labelKey: 'settings.tabs.open_new' },
  ] as const;

  /** System, Dark and Light (req-500). */
  protected readonly themes = THEME_CATALOG;

  /** Vivid and Muted (req-976). */
  protected readonly codeColours = [
    { id: 'vivid', labelKey: 'settings.appearance.code_colours_vivid' },
    { id: 'muted', labelKey: 'settings.appearance.code_colours_muted' },
  ] as const;

  /** The mode's own accent -- what `'theme'` resolves to. */
  private readonly seedAccent = computed(() => this.theme.accent());

  /** The concrete hex for the current accent -- seeds the custom colour input. */
  protected readonly accentHex = computed(() =>
    resolveAccentHex(this.settings.appearanceAccent(), this.seedAccent()),
  );

  /** The theme's own accent hex -- the swatch for the `'theme'` option. */
  protected readonly seedAccentHex = computed(() =>
    resolveAccentHex(THEME_ACCENT, this.seedAccent()),
  );

  /** True when the accent is a custom hex rather than a preset or the theme sentinel. */
  protected readonly accentIsCustom = computed(() => {
    const accent = this.settings.appearanceAccent();
    return accent !== THEME_ACCENT && !this.accents.some((preset) => preset.id === accent);
  });

  protected onThemeChange(id: string): void {
    this.settings.setAppearanceTheme(id);
  }

  protected onCodeColoursChange(id: string): void {
    this.settings.setAppearanceCodeColours(id);
  }

  protected onReadableLineChange(on: boolean): void {
    this.settings.setEditorReadableLine(on);
  }

  protected onFontFamilyChange(id: string): void {
    this.settings.setEditorFontFamily(id);
  }

  protected onOpenDocumentsChange(mode: string): void {
    this.settings.setOpenDocuments(mode === 'new-tab' ? 'new-tab' : 'replace');
  }

  protected async onPlantUmlPath(which: 'jar' | 'java', value: string): Promise<void> {
    this.settings.setPlantUmlPath(which, value);
    await this.settings.flush();
    await this.refreshPlantUml();
  }

  protected async pickPlantUml(which: 'jar' | 'java'): Promise<void> {
    const chosen = await this.plantUml.pick(which);
    if (chosen !== null) {
      await this.onPlantUmlPath(which, chosen);
    }
  }

  private async refreshPlantUml(): Promise<void> {
    const found = await this.plantUml.status();
    this.plantUmlStatus.set(found.java === null ? 'no_java' : found.jar === null ? 'no_jar' : 'ready');
  }

  protected onTextSizeChange(size: number): void {
    this.settings.setEditorTextSize(size);
  }

  protected onAccentChange(value: string): void {
    this.settings.setAppearanceAccent(value);
  }

  /** The custom swatch opens the drawn colour picker (req-471); every change previews live. */
  protected onCustomAccent(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const previous = this.settings.appearanceAccent();
    this.pickers.pickColor({
      anchor: { left: box.left, top: box.bottom, above: box.top },
      value: this.accentHex(),
      onInput: (hex) => this.onAccentChange(hex),
      onCommit: (hex) => this.onAccentChange(hex),
      onCancel: () => this.onAccentChange(previous),
    });
  }
}
