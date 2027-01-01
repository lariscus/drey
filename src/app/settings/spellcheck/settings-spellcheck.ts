// i18n: catalog
import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { BUNDLED_DICTIONARIES, type SpellcheckConfig } from '../../../../shared/app-config';
import { SpellLanguage } from '../../../../shared/ipc-api';
import { SettingsService } from '../../services/settings.service';
import { SpellcheckService } from '../../services/spellcheck.service';
import { Icon } from '../../icons/icon';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsCard, type SettingsRowData } from '../settings-card/settings-card';
import { SettingsPane } from '../settings-pane/settings-pane';

/**
 * "Spelling" settings category: the master switch, the active dictionary,
 * and the list of dictionaries -- German and English ship with the app,
 * anything else is a Hunspell `.aff`/`.dic` pair the user points at.
 *
 * The list comes from the main process rather than from the config alone,
 * because only it knows whether a dictionary actually *loads*: a custom
 * entry whose files were moved must show as broken here instead of quietly
 * checking nothing.
 */
@Component({
  selector: 'app-settings-spellcheck',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, SettingsPane, SettingsCard, I18nPipe],
  templateUrl: './settings-spellcheck.html',
  styleUrls: ['./settings-spellcheck.css'],
})
export class SettingsSpellcheck implements OnInit {
  private readonly settings = inject(SettingsService);
  private readonly spellcheck = inject(SpellcheckService);
  private readonly t = inject(I18nService).facade.t;

  protected readonly config = computed(() => this.settings.draft()?.spellcheck ?? null);

  /**
   * What the language list shows: the load state from the main process,
   * merged with dictionaries the draft has added but not yet saved (the
   * main process learns of those a moment later, with the save).
   */
  protected readonly languages = computed<SpellLanguage[]>(() => {
    const known = this.spellcheck.languages();
    const draft = this.config();
    if (!draft) {
      return known;
    }
    const seen = new Set(known.map((entry) => entry.id));
    const pending = draft.dictionaries
      .filter((entry) => !seen.has(entry.id))
      .map<SpellLanguage>((entry) => ({
        id: entry.id,
        label: entry.label,
        builtin: false,
        loaded: true,
      }));
    const removed = new Set(
      known
        .filter((entry) => !entry.builtin)
        .map((entry) => entry.id)
        .filter((id) => !draft.dictionaries.some((entry) => entry.id === id)),
    );
    return [...known.filter((entry) => !removed.has(entry.id)), ...pending];
  });

  protected readonly bundledIds = new Set(BUNDLED_DICTIONARIES.map((entry) => entry.id));

  protected readonly rows = computed<readonly SettingsRowData[]>(() => {
    const spell = this.config();
    return spell === null ? [] : [
      {
        key: 'spelling', id: 'spell-enabled', label: this.t('settings.spellcheck.enabled'),
        toggle: { value: spell.enabled, onChange: (enabled) => this.change({ enabled }) },
      },
      {
        id: 'spell-auto', label: this.t('settings.spellcheck.auto_detect'),
        description: this.t('settings.spellcheck.auto_detect_desc'),
        toggle: { value: spell.autoDetect, disabled: !spell.enabled, onChange: (autoDetect) => this.change({ autoDetect }) },
      },
      {
        key: 'spelling.language', id: 'spell-language', label: this.t('settings.spellcheck.language'),
        select: {
          value: spell.language, disabled: !spell.enabled,
          options: this.languages().map(({ id, label, loaded }) => ({ value: id, label: loaded ? label : this.t('settings.spellcheck.cannot_load', { name: label }), disabled: !loaded })),
          onChange: (language) => this.change({ language }),
        },
      },
    ];
  });

  /** The global personal list, and the list pinned to the active dictionary. */
  protected readonly wordLists = computed(() => {
    const draft = this.config();
    const id = draft?.language ?? 'de';
    const language = this.languages().find((entry) => entry.id === id)?.label ?? id;
    return [
      {
        target: 'personal' as const, id: 'spell-personal', words: draft?.personalWords ?? [], label: this.t('settings.spellcheck.personal'),
        empty: this.t('settings.spellcheck.personal_empty'), hint: this.t('settings.spellcheck.personal_desc'),
      },
      {
        target: 'language' as const, id: 'spell-lang-word', words: draft?.languageWords[id] ?? [], label: this.t('settings.spellcheck.language_words', { language }),
        empty: this.t('settings.spellcheck.language_words_empty'), hint: this.t('settings.spellcheck.language_words_desc'),
      },
    ];
  });

  ngOnInit(): void {
    void this.spellcheck.refreshLanguages();
  }

  /** The cached verdicts belong to the policy and the dictionary they were made with. */
  private change(patch: Partial<SpellcheckConfig>): void {
    this.settings.patchSpellcheck(patch);
    this.spellcheck.invalidate();
  }

  /** Opens the picker ("Add dictionary …") and adds the result to the draft. */
  protected async addDictionary(): Promise<void> {
    const dictionary = await this.spellcheck.pickDictionary();
    if (dictionary) {
      this.settings.addDictionary(dictionary);
    }
  }

  protected removeDictionary(id: string): void {
    this.settings.removeDictionary(id);
    this.spellcheck.invalidate();
  }

  protected addWord(input: HTMLInputElement, target: 'language' | 'personal'): void {
    const value = input.value.trim();
    if (value === '') {
      return;
    }
    this.settings.addSpellWord(value, target);
    input.value = '';
    this.spellcheck.invalidate();
  }

  protected removeWord(word: string, target: 'language' | 'personal'): void {
    this.settings.removeSpellWord(word, target);
    this.spellcheck.invalidate();
  }
}
