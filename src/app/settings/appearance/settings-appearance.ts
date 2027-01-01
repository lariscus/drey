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
import { I18nPipe, I18nService } from '../../i18n';
import { PickerService } from '../../pickers';
import { PlantUmlService } from '../../services/plantuml.service';
import { SettingsService } from '../../services/settings.service';
import { ThemeService } from '../../services/theme.service';
import { SettingsCard, SettingsRow, type SettingsRowData } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';

@Component({
  selector: 'app-settings-appearance',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsPane, SettingsCard, SettingsRow, I18nPipe],
  templateUrl: './settings-appearance.html',
  styleUrls: ['./settings-appearance.css'],
})
export class SettingsAppearance {
  protected readonly settings = inject(SettingsService);
  private readonly pickers = inject(PickerService);
  private readonly theme = inject(ThemeService);
  private readonly plantUml = inject(PlantUmlService);
  private readonly t = inject(I18nService).facade.t;

  /** req-654c: where Java and the jar were found under the saved paths (Diagrams card). */
  private readonly plantUmlStatus = signal<'ready' | 'no_java' | 'no_jar' | null>(null);

  constructor() {
    void this.refreshPlantUml();
  }
  protected readonly textSizes = EDITOR_TEXT_SIZES;
  protected readonly accents = ACCENT_PRESETS;
  protected readonly themeAccent = THEME_ACCENT;

  protected readonly lookRows = computed<readonly SettingsRowData[]>(() => [
    {
      key: 'theme', id: 'app-theme', label: this.t('settings.appearance.theme'),
      select: {
        value: this.settings.appearanceTheme(),
        options: THEME_CATALOG.map(({ id, labelKey }) => ({ value: id, label: this.t(labelKey) })),
        onChange: (id) => this.settings.setAppearanceTheme(id),
      },
    },
    {
      key: 'codeColours', id: 'app-code-colours', label: this.t('settings.appearance.code_colours'),
      select: {
        value: this.settings.appearanceCodeColours(),
        options: [
          { value: 'vivid', label: this.t('settings.appearance.code_colours_vivid') },
          { value: 'muted', label: this.t('settings.appearance.code_colours_muted') },
        ],
        onChange: (id) => this.settings.setAppearanceCodeColours(id),
      },
    },
  ]);

  protected readonly fontRow = computed<SettingsRowData>(() => ({
    key: 'editorFont', id: 'editor-font-family', label: this.t('settings.appearance.editor_font'),
    select: {
      value: this.settings.editorFontFamily(),
      options: EDITOR_FONT_FAMILIES.map(({ id, label }) => ({ value: id, label })),
      onChange: (id) => this.settings.setEditorFontFamily(id),
    },
  }));

  protected readonly lineRow = computed<SettingsRowData>(() => ({
    key: 'readableLine', id: 'editor-readable-line', label: this.t('settings.editor.readable_line'),
    description: this.t('settings.appearance.readable_line_desc'),
    toggle: { value: this.settings.editorReadableLine(), onChange: (on) => this.settings.setEditorReadableLine(on) },
  }));

  /** Tabs (req-627): replace the tab an open leaves, or a new tab each time. */
  protected readonly tabRows = computed<readonly SettingsRowData[]>(() => [
    {
      key: 'openDocuments', id: 'open-documents', label: this.t('settings.tabs.open_documents'),
      description: this.t('settings.tabs.open_documents_desc'),
      select: {
        value: this.settings.openDocuments(),
        options: [
          { value: 'replace', label: this.t('settings.tabs.open_current') },
          { value: 'new-tab', label: this.t('settings.tabs.open_new') },
        ],
        onChange: (mode) => this.settings.setOpenDocuments(mode === 'new-tab' ? 'new-tab' : 'replace'),
      },
    },
  ]);

  /** req-654c: PlantUML is drawn by the installed plantuml.jar under the installed Java. */
  protected readonly diagramRows = computed<readonly SettingsRowData[]>(() => {
    const status = this.plantUmlStatus();
    const found: SettingsRowData[] = status === null ? [] : [{ key: 'plantuml.status', label: this.t('settings.plantuml.status'), value: this.t(`settings.plantuml.status.${status}`) }];
    return [
      {
        key: 'maps.always', id: 'maps-always', label: this.t('settings.maps.always'),
        description: this.t('settings.maps.always_desc'),
        toggle: { value: this.settings.alwaysShowMaps(), onChange: (on) => this.settings.setAlwaysShowMaps(on) },
      },
      this.programRow('jar', this.settings.plantUmlPaths().jarPath),
      this.programRow('java', this.settings.plantUmlPaths().javaPath),
      ...found,
    ];
  });

  private programRow(which: 'jar' | 'java', value: string): SettingsRowData {
    return {
      key: `plantuml.${which}`, id: `plantuml-${which}`, label: this.t(`settings.plantuml.${which}`),
      description: this.t(`settings.plantuml.${which}_desc`),
      text: { value, wide: true, onChange: (path) => void this.onPlantUmlPath(which, path) },
      buttons: [{ icon: 'folder', label: this.t('settings.plantuml.choose'), onClick: () => void this.pickPlantUml(which) }],
    };
  }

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

  private async onPlantUmlPath(which: 'jar' | 'java', value: string): Promise<void> {
    this.settings.setPlantUmlPath(which, value);
    await this.settings.flush();
    await this.refreshPlantUml();
  }

  private async pickPlantUml(which: 'jar' | 'java'): Promise<void> {
    const chosen = await this.plantUml.pick(which);
    if (chosen !== null) {
      await this.onPlantUmlPath(which, chosen);
    }
  }

  private async refreshPlantUml(): Promise<void> {
    const found = await this.plantUml.status();
    this.plantUmlStatus.set(found.java === null ? 'no_java' : found.jar === null ? 'no_jar' : 'ready');
  }

  /** The custom swatch opens the drawn colour picker (req-471); every change previews live. */
  protected onCustomAccent(event: MouseEvent): void {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const previous = this.settings.appearanceAccent();
    this.pickers.pickColor({
      anchor: { left: box.left, top: box.bottom, above: box.top },
      value: this.accentHex(),
      onInput: (hex) => this.settings.setAppearanceAccent(hex),
      onCommit: (hex) => this.settings.setAppearanceAccent(hex),
      onCancel: () => this.settings.setAppearanceAccent(previous),
    });
  }
}
