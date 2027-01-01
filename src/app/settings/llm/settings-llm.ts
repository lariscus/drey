// i18n: catalog
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  defaultContextWindow as providerContextWindow,
  type LlmConfig,
  LlmProviderId,
  PROVIDER_PRESETS,
  PROVIDER_PRESET_IDS,
  validContextWindow,
  validMaxOutputTokens,
} from '../../../../shared/app-config';
import { parseBudget } from '../../../../shared/budget';
import { LlmDebugEntry, type BudgetsView } from '../../../../shared/ipc-api';
import { LlmCapabilities, maskSecret, toCurl } from '../../../../shared/llm';
import { sameAddress } from '../../../../shared/config/key-address';
import { keyIsElsewhere, keyIsOffered, llmKeyForRequest, llmKeyOf } from '../../../../shared/config/provider-keys';
import { I18nPipe, I18nService } from '../../i18n';
import { LlmDebugService } from '../../llm';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow, type SettingsRowData } from '../settings-card/settings-card';
import { SettingsPluginModels } from './settings-plugin-models';

/**
 * "LLM" settings category: the provider select (ADR-0047), then the
 * per-provider fields -- for the HTTP presets the base URL, the bearer API
 * key, a model box filled from a live model listing (but free-form, so a
 * server that doesn't expose one can still be driven), a connection test,
 * and a debug log of every request the app has sent this session.
 *
 * Pure view -- every config change goes through `SettingsService.patchLlm`,
 * which writes the self-saving *draft*.
 */
@Component({
  selector: 'app-settings-llm',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsPluginModels, SettingsRow],
  host: { style: 'display: contents' }, // i18n-ignore: a style, not text
  templateUrl: './settings-llm.html',
  styleUrls: ['./settings-llm.css'],
})
export class SettingsLlm implements OnInit, OnDestroy {
  protected readonly settings = inject(SettingsService);
  protected readonly debug = inject(LlmDebugService);
  private readonly i18n = inject(I18nService);
  private readonly t = this.i18n.facade.t;

  /** The request log is folded until asked for. */
  protected readonly logOpen = signal(false);

  protected readonly activePreset = computed(
    () => PROVIDER_PRESETS[this.llm()?.provider ?? 'lmstudio'],
  );

  /** The draft's LLM block. */
  protected readonly llm = computed(() => this.settings.draft()?.llm ?? null);

  protected readonly connectionRows = computed<readonly SettingsRowData[]>(() => {
    const llm = this.llm();
    const { capabilities, unbuilt, fieldGroup } = this.activePreset();
    const hints = this.capabilityHints(capabilities).join(' · ');
    return llm === null ? [] : [
      {
        key: 'llm.enabled', id: 'llm-enabled', label: this.t('settings.llm.enable'),
        description: this.t('settings.llm.enable_hint'),
        toggle: { value: llm.enabled, onChange: (enabled) => this.onEnabledChange(enabled) },
      },
      {
        key: 'llm.provider', id: 'llm-provider', label: this.t('settings.llm.provider'),
        lines: [
          ...(hints === '' ? [] : [{ text: `${hints}.` }]),
          ...(llm.pluginModel ? [{ text: this.t('settings.llm.plugin_in_use', { name: llm.pluginModel.name }) }] : []),
          ...(unbuilt ? [{ text: this.t('settings.llm.pending') }] : []),
        ],
        select: {
          value: llm.provider,
          // A provider this build cannot run is not offered; one already configured stays listed, greyed.
          options: PROVIDER_PRESET_IDS.filter((id) => !PROVIDER_PRESETS[id].unbuilt || id === llm.provider).map((id) => ({ value: id, label: PROVIDER_PRESETS[id].label, disabled: !!PROVIDER_PRESETS[id].unbuilt })),
          onChange: (id) => this.onProviderChange(id as LlmProviderId),
        },
      },
      {
        key: 'llm.may-read-private', id: 'llm-may-read-private', label: this.t('settings.llm.may_read_private'),
        description: this.t('settings.llm.may_read_private_hint'),
        toggle: { value: llm.mayReadPrivate, onChange: (mayReadPrivate) => this.settings.patchLlm({ mayReadPrivate }) },
      },
      ...(fieldGroup === 'http' ? this.accessRows(llm) : []),
    ];
  });

  private accessRows({ enabled, baseUrl }: LlmConfig): readonly SettingsRowData[] {
    const disabled = !enabled;
    const shown = this.showApiKey();
    return [
      {
        key: 'llm.base-url', id: 'llm-base-url', label: this.t('settings.llm.base_url'),
        text: { value: baseUrl, live: true, disabled, onChange: (url) => this.onBaseUrlChange(url) },
      },
      {
        key: 'llm.api-key', id: 'llm-api-key', label: this.t('settings.llm.api_key'),
        lines: [{ text: this.keyStatus(), status: this.savedKeyMask() !== null && !this.apiKeyUnsaved() ? 'ok' : undefined }],
        text: { value: this.apiKey(), type: shown ? 'text' : 'password', live: true, disabled, onChange: (key) => this.settings.setLlmApiKey(key) },
        buttons: [
          { label: this.t(shown ? 'settings.llm.key_hide' : 'settings.llm.key_show'), pressed: shown, disabled, onClick: () => this.showApiKey.set(!shown) },
          ...(this.keyOffered() ? [{ id: 'llm-use-stored-key', label: this.t('settings.llm.key_use'), disabled, onClick: () => this.settings.useOfferedKey() }] : []),
        ],
      },
      ...(this.budgets()?.connection
        ? [{
            key: 'llm.budget', id: 'llm-budget', label: this.t('settings.llm.budget'),
            text: { value: this.budgetText(), disabled, invalid: this.budgetInvalid(), onChange: (text: string) => this.onBudgetChange(text) },
          }]
        : []),
    ];
  }

  protected readonly modelRows = computed<readonly SettingsRowData[]>(() => {
    const llm = this.llm();
    if (llm === null) {
      return [];
    }
    const { unbuilt, fieldGroup } = this.activePreset();
    const disabled = !llm.enabled;
    return fieldGroup === 'http' ? this.limitRows(llm) : fieldGroup !== 'cli' ? [] : [{
      key: 'llm.model', id: 'llm-model-cli', label: this.t('settings.llm.model'),
      description: this.t('settings.llm.cli_hint'),
      text: { value: llm.model ?? '', live: true, disabled: disabled || !!unbuilt, title: unbuilt ? this.t('settings.llm.pending') : '', onChange: (model) => this.onModelChange(model) },
    }];
  });

  private limitRows({ enabled, model, maxOutputTokens, contextWindows, provider }: LlmConfig): readonly SettingsRowData[] {
    const disabled = !enabled;
    const test = this.settings.connectionTest();
    const testing = this.settings.testing();
    return [
      {
        key: 'llm.max-output', id: 'llm-max-output', label: this.t('settings.llm.max_output'),
        description: this.t('settings.llm.max_output_hint', { default: DEFAULT_MAX_OUTPUT_TOKENS }),
        // Empty or not a whole number in range is no value (the default applies); typing a digit never rewrites the field.
        number: { value: maxOutputTokens, min: 256, step: 256, live: true, disabled, onChange: (tokens) => this.settings.patchLlm({ maxOutputTokens: validMaxOutputTokens(tokens) }) },
      },
      {
        // req-540: the provider's window is shown while the selected model has none of its own.
        key: 'llm.context-window', id: 'llm-context-window', label: this.t('settings.llm.context_window'),
        description: this.t('settings.llm.context_window_hint', { default: providerContextWindow(provider) }),
        number: { value: (model ? contextWindows[model] : undefined) ?? null, min: 2048, step: 1024, live: true, disabled: disabled || !model, onChange: (tokens) => this.onContextWindowChange(tokens) },
      },
      {
        key: 'llm.test', id: 'llm-test', label: this.t('settings.llm.connection'),
        lines: test === null ? [] : [{ text: test.message, status: test.ok ? 'ok' : 'error' }],
        buttons: [{ id: 'llm-test', label: this.t(testing ? 'settings.llm.testing' : 'settings.llm.test'), disabled: disabled || testing, onClick: () => void this.settings.testConnection() }],
      },
    ];
  }

  protected readonly logRow = computed<SettingsRowData>(() => {
    const open = this.logOpen();
    const count = this.entries().length;
    return {
      key: 'llm.log', id: 'llm-log-toggle', label: this.t('settings.llm.log.title'),
      description: this.t('settings.llm.log.count', { n: count }),
      buttons: [
        ...(open ? [{ label: this.t('settings.llm.log.clear'), disabled: count === 0, onClick: () => this.debug.clear() }] : []),
        { id: 'llm-log-toggle', label: this.t(open ? 'settings.llm.log.hide' : 'settings.llm.log.show'), expanded: open, onClick: () => this.logOpen.set(!open) },
      ],
    };
  });

  /** The key of the draft's provider at its address; `''` = there is none. */
  private readonly apiKey = computed<string>(() => {
    const llm = this.llm();
    return llm === null ? '' : (llmKeyOf(llm) ?? '');
  });

  /** The key saved for the draft's provider at the address in the draft. */
  private readonly savedKey = computed<string>(() => {
    const llm = this.llm();
    const apiKeys = this.settings.config()?.llm.apiKeys;
    return llm === null || apiKeys === undefined ? '' : (llmKeyOf({ ...llm, apiKeys }) ?? '');
  });

  /** Newest first: when you are debugging you care about the last attempt. */
  protected readonly entries = computed<LlmDebugEntry[]>(() => [...this.debug.entries()].reverse());

  /** Which entry's detail is expanded. */
  protected readonly openEntry = signal<number | null>(null);
  /** Entry id whose curl was just copied, for the transient "Copied" label. */
  protected readonly copied = signal<number | null>(null);
  /** Reveal the API key as plain text (to check what is actually stored). */
  private readonly showApiKey = signal(false);

  /** Highest entry id already auto-expanded, so a collapse isn't undone on re-render. */
  private lastAutoOpened = 0;

  /** The key as *persisted*, masked -- "is a key actually saved?" at a glance. */
  private readonly savedKeyMask = computed<string | null>(() => {
    const key = this.savedKey();
    return key === '' ? null : maskSecret(key);
  });

  /** The draft's key differs from the saved one -- it is still being typed. */
  private readonly apiKeyUnsaved = computed<boolean>(() => this.apiKey() !== this.savedKey());

  /** A key an older Drey stored for this provider without its address waits for the owner's yes. */
  private readonly keyOffered = computed<boolean>(() => {
    const llm = this.llm();
    return llm !== null && keyIsOffered(llm);
  });

  /** The one status line under the key field. */
  private keyStatus(): string {
    if (this.apiKeyUnsaved()) {
      return this.i18n.t('settings.llm.key_pending');
    }
    const mask = this.savedKeyMask();
    if (mask !== null) {
      return this.i18n.t('settings.llm.key_saved', { mask });
    }
    const llm = this.llm();
    if (this.keyOffered()) {
      return this.i18n.t('settings.llm.key_offered');
    }
    if (llm !== null && keyIsElsewhere(llm)) {
      return this.i18n.t('settings.llm.key_other_address');
    }
    return this.i18n.t(this.keyRequired() ? 'settings.llm.key_required' : 'settings.llm.key_local');
  }

  /** The configured model plus anything the endpoint currently lists, de-duplicated. */
  protected readonly modelOptions = computed<string[]>(() => {
    const current = this.llm()?.model;
    const listed = this.settings.models();
    return current && !listed.includes(current) ? [current, ...listed] : listed;
  });

  /**
   * The most common 401 cause, called out explicitly: the app sent no
   * `Authorization` header at all. That is a different problem from a key
   * the server rejects -- usually a stale main process or a
   * key that was typed but never saved.
   */
  protected readonly unauthorizedWithoutKey = computed<boolean>(() => {
    const last = this.entries()[0];
    return !!last && (last.status === 401 || last.status === 403) && !last.authSent;
  });

  constructor() {
    // Auto-expand each newly arriving entry: while debugging, the request
    // you just triggered is the one you want to read. Guarded by id so
    // collapsing it manually isn't undone by an unrelated re-render.
    // req-871: the saved key or provider changed — its budget is another one.
    effect(() => {
      this.settings.config()?.llm;
      void this.readBudgets();
    });
    effect(() => {
      const newest = this.debug.entries().at(-1);
      if (newest && newest.id > this.lastAutoOpened) {
        this.lastAutoOpened = newest.id;
        this.openEntry.set(newest.id);
      }
    });
  }

  ngOnInit(): void {
    void this.debug.start();
    this.offBudgets = window.dreyApi?.onBudgetsChanged?.(() => void this.readBudgets()) ?? ((): void => undefined);
  }

  ngOnDestroy(): void {
    this.debug.stop();
    this.offBudgets();
  }

  /**
   * req-871: the month budget of the connection's API key — the same entry Settings → Accounts edits
   * when a crew account is billed on that key. Shown once a hosted key is saved; '' = none.
   */
  private readonly budgets = signal<BudgetsView | null>(null);
  private readonly budgetInvalid = signal(false);
  private readonly budgetText = computed(() => {
    const view = this.budgets();
    const held = view?.budgets.find((budget) => budget.key === view.connection?.key);
    return held === undefined ? '' : String(held.monthlyBudgetUsd);
  });
  private offBudgets: () => void = () => undefined;

  private async readBudgets(): Promise<void> {
    const read = window.dreyApi?.budgets?.();
    this.budgets.set(read === undefined ? null : await read.catch(() => null));
  }

  private onBudgetChange(text: string): void {
    const value = parseBudget(text);
    const connection = this.budgets()?.connection ?? null;
    this.budgetInvalid.set(value === 'invalid');
    if (value === 'invalid' || connection === null) {
      return;
    }
    void window.dreyApi
      .setBudget({ key: connection.key, label: connection.label, monthlyBudgetUsd: value })
      .then((view) => this.budgets.set(view), () => this.budgetInvalid.set(true));
  }

  private onEnabledChange(enabled: boolean): void {
    this.settings.patchLlm({ enabled });
    if (enabled) {
      void this.settings.refreshModels();
    }
  }

  /**
   * Switching provider pre-fills the draft's base URL from the preset
   * (`chat()` always uses the saved config, which follows a moment
   * later). The model stays as-is: many presets
   * share id conventions, and blanking a typed id would be rude. Each
   * provider and address has its own key, so the field shows another one or none.
   */
  private onProviderChange(provider: LlmProviderId): void {
    const preset = PROVIDER_PRESETS[provider];
    // req-1007: another connection is not the one the owner trusted with private folders — `patchLlm` turns the flag off.
    this.settings.patchLlm({
      provider,
      ...(preset.defaultBaseUrl !== null ? { baseUrl: preset.defaultBaseUrl } : {}),
    });
    this.showApiKey.set(false);
    this.settings.forgetProbes();
    // The address of a typed server is only a proposal here: its key goes out when the owner asks for the list.
    const proposedOnly = provider === 'openai-compat' && this.apiKey() !== '';
    if (preset.capabilities.modelListing && !proposedOnly) {
      void this.settings.refreshModels();
    }
  }

  /** Cloud presets need a key before anything works; local ones usually don't. */
  private keyRequired(): boolean {
    return this.activePreset().requiresApiKey;
  }

  /** One line per missing capability, so the degradation is visible up front. */
  private capabilityHints(capabilities: LlmCapabilities): string[] {
    const hints: string[] = [];
    if (!capabilities.tools) {
      hints.push(this.i18n.t('settings.llm.cap.no_tools'));
    }
    if (!capabilities.modelListing) {
      hints.push(this.i18n.t('settings.llm.cap.no_listing'));
    }
    if (!capabilities.imageAttachments) {
      hints.push(this.i18n.t('settings.llm.cap.no_images'));
    }
    if (!capabilities.streaming) {
      hints.push(this.i18n.t('settings.llm.cap.no_streaming'));
    }
    return hints;
  }

  // These fire on every keystroke and write straight into the draft. The
  // value is stored *verbatim*: trimming here would rewrite the bound
  // `[value]` mid-typing and eat the space the user just pressed.
  // `normalizeAppConfig` trims on save, which is where it belongs.

  private onBaseUrlChange(baseUrl: string): void {
    // req-1007: a new address is a new connection — `patchLlm` turns the flag off until the owner sets it again.
    const before = this.llm()?.baseUrl;
    this.settings.patchLlm({ baseUrl });
    if (before !== undefined && !sameAddress(before, baseUrl)) {
      this.settings.forgetProbes();
    }
  }

  protected onModelChange(model: string): void {
    this.settings.patchLlm({ model: model === '' ? null : model });
  }

  /** req-540: the selected model's context window; empty or out of range removes its entry (the default applies). */
  private onContextWindowChange(value: number): void {
    const llm = this.llm();
    if (llm === null || llm.model === null) {
      return;
    }
    const tokens = validContextWindow(value);
    const model = llm.model;
    const others = Object.fromEntries(Object.entries(llm.contextWindows).filter(([id]) => id !== model));
    this.settings.patchLlm({ contextWindows: tokens === null ? others : { ...others, [model]: tokens } });
  }

  protected toggleEntry(id: number): void {
    this.openEntry.update((current) => (current === id ? null : id));
  }

  /** The masked, display-safe command shown in the panel. */
  protected curlFor(entry: LlmDebugEntry): string {
    return toCurl(entry);
  }

  /**
   * Puts a *working* curl on the clipboard -- the real key is substituted
   * for the mask. Deliberate, explicit action: the panel itself stays
   * safe to screenshot.
   */
  protected async copyCurl(entry: LlmDebugEntry): Promise<void> {
    // The key of the provider and address the request went to, not of the ones set now.
    const command = toCurl(entry, llmKeyForRequest(this.llm()?.apiKeys ?? {}, entry.provider, entry.url));
    try {
      await navigator.clipboard.writeText(command);
      this.copied.set(entry.id);
      setTimeout(() => {
        if (this.copied() === entry.id) {
          this.copied.set(null);
        }
      }, 1500);
    } catch {
      // Clipboard denied -- the command is visible in the panel to copy by hand.
    }
  }
}
