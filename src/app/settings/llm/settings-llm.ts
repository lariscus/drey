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
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';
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

  /** The request log is folded until asked for. */
  protected readonly logOpen = signal(false);

  /** The provider catalogue and the draft's active id. */
  /** A provider this build cannot run is not offered; one already configured stays listed, greyed. */
  protected readonly providerIds = computed(() => PROVIDER_PRESET_IDS.filter((id) => !PROVIDER_PRESETS[id].unbuilt || id === this.llm()?.provider));
  protected readonly presets = PROVIDER_PRESETS;
  protected readonly activePreset = computed(
    () => PROVIDER_PRESETS[this.llm()?.provider ?? 'lmstudio'],
  );

  /** The draft's LLM block. */
  protected readonly llm = computed(() => this.settings.draft()?.llm ?? null);

  /** The key of the draft's provider at its address; `''` = there is none. */
  protected readonly apiKey = computed<string>(() => {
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
  protected readonly showApiKey = signal(false);

  /** Highest entry id already auto-expanded, so a collapse isn't undone on re-render. */
  private lastAutoOpened = 0;

  /** The key as *persisted*, masked -- "is a key actually saved?" at a glance. */
  protected readonly savedKeyMask = computed<string | null>(() => {
    const key = this.savedKey();
    return key === '' ? null : maskSecret(key);
  });

  /** The draft's key differs from the saved one -- it is still being typed. */
  protected readonly apiKeyUnsaved = computed<boolean>(() => this.apiKey() !== this.savedKey());

  /** A key an older Drey stored for this provider without its address waits for the owner's yes. */
  protected readonly keyOffered = computed<boolean>(() => {
    const llm = this.llm();
    return llm !== null && keyIsOffered(llm);
  });

  /** The one status line under the key field. */
  protected keyStatus(): string {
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
  protected readonly budgets = signal<BudgetsView | null>(null);
  protected readonly budgetInvalid = signal(false);
  protected readonly budgetText = computed(() => {
    const view = this.budgets();
    const held = view?.budgets.find((budget) => budget.key === view.connection?.key);
    return held === undefined ? '' : String(held.monthlyBudgetUsd);
  });
  private offBudgets: () => void = () => undefined;

  private async readBudgets(): Promise<void> {
    const read = window.dreyApi?.budgets?.();
    this.budgets.set(read === undefined ? null : await read.catch(() => null));
  }

  protected onBudgetChange(text: string): void {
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

  protected onEnabledChange(enabled: boolean): void {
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
  protected onProviderChange(provider: LlmProviderId): void {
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
  protected keyRequired(): boolean {
    return this.activePreset().requiresApiKey;
  }

  /** One line per missing capability, so the degradation is visible up front. */
  protected capabilityHints(capabilities: LlmCapabilities): string[] {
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

  /** Why the configured provider cannot answer in this build. */
  protected readonly pendingProviderNote = computed<string | null>(() => (this.activePreset().unbuilt ? this.i18n.t('settings.llm.pending') : null));

  // These fire on every keystroke and write straight into the draft. The
  // value is stored *verbatim*: trimming here would rewrite the bound
  // `[value]` mid-typing and eat the space the user just pressed.
  // `normalizeAppConfig` trims on save, which is where it belongs.

  protected onBaseUrlChange(baseUrl: string): void {
    // req-1007: a new address is a new connection — `patchLlm` turns the flag off until the owner sets it again.
    const before = this.llm()?.baseUrl;
    this.settings.patchLlm({ baseUrl });
    if (before !== undefined && !sameAddress(before, baseUrl)) {
      this.settings.forgetProbes();
    }
  }

  /** req-1007: the owner's switch *May read private folders* for this connection. */
  protected onMayReadPrivateChange(mayReadPrivate: boolean): void {
    this.settings.patchLlm({ mayReadPrivate });
  }

  /** The key of this provider and address; empty clears it (LM Studio needs none, Unsloth Desktop does). */
  protected onApiKeyChange(apiKey: string): void {
    this.settings.setLlmApiKey(apiKey);
  }

  protected onModelChange(model: string): void {
    this.settings.patchLlm({ model: model === '' ? null : model });
  }

  protected readonly defaultMaxOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS;

  /** Empty or not a whole number in range = no value (the default applies); typing a digit never rewrites the field. */
  protected onMaxOutputChange(value: string): void {
    this.settings.patchLlm({ maxOutputTokens: validMaxOutputTokens(Number(value.trim() === '' ? NaN : value)) });
  }

  /** req-540: the selected provider's window, shown while the selected model has none of its own. */
  protected readonly defaultContextWindow = computed(() => providerContextWindow(this.llm()?.provider ?? 'lmstudio'));

  /** req-540: the selected model's context window; empty or out of range removes its entry (the default applies). */
  protected onContextWindowChange(value: string): void {
    const llm = this.llm();
    if (llm === null || llm.model === null) {
      return;
    }
    const tokens = validContextWindow(Number(value.trim() === '' ? NaN : value));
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
