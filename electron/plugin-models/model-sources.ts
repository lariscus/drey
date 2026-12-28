/** The models plugins bring for Pia, behind `ctx.models` (ADR-0211). */
import { EFFORT_LEVELS, type LlmCapabilities, type PluginModelRow } from '../../shared/llm';
import type { ModelCan, ModelSource, SourceModel } from '../../shared/plugin-api';
import { pluginModelId, type PluginModelPick } from '../../shared/config/plugin-model';
import type { ModelSourceRow } from '../../shared/ipc-api';
import { i18n } from '../../shared/i18n';

/** A source as long as it is registered. */
export interface RegisteredSource {
  readonly source: ModelSource;
  /** Aborts when it goes. */
  readonly gone: AbortSignal;
}

const ID = /^[\w-]+(\.[\w-]+)*$/;

export class ModelSources {
  private readonly sources = new Map<string, RegisteredSource>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly log: (message: string) => void) {}

  register(pluginId: string, source: ModelSource): () => void {
    const { id } = source;
    const why = !ID.test(id) || (id !== pluginId && !id.startsWith(`${pluginId}.`)) ? `is no id of the plugin "${pluginId}"` : this.sources.has(id) ? 'is taken' : null;
    if (why !== null) {
      this.log(`the models "${id}" are not offered: the id ${why}`);
      return () => undefined;
    }
    const over = new AbortController();
    this.sources.set(id, { source, gone: over.signal });
    const off = source.onChange?.(() => this.changed());
    this.changed();
    return () => {
      if (over.signal.aborted) {
        return;
      }
      off?.();
      this.sources.delete(id);
      over.abort();
      this.changed();
    };
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** The model behind a choice, and why it cannot answer now; `source` and `model` are there where it can. */
  find({ source: id, model: modelId, name }: Pick<PluginModelPick, 'source' | 'model' | 'name'>): (RegisteredSource & { readonly model: SourceModel }) | { readonly why: string } {
    const registered = this.sources.get(id);
    const model = registered === undefined ? undefined : this.modelsOf(registered.source).find((one) => one.id === modelId);
    if (registered === undefined || model === undefined) {
      return { why: i18n.t('conversation.model.plugin_gone', { name }) };
    }
    return model.unavailable === undefined ? { ...registered, model } : { why: model.unavailable };
  }

  /** What is kept of a choice from the list; null for a model that is not there. */
  pickOf({ source: id, model: modelId }: Pick<PluginModelPick, 'source' | 'model'>): PluginModelPick | null {
    const source = this.sources.get(id)?.source;
    const model = source === undefined ? undefined : this.modelsOf(source).find((one) => one.id === modelId);
    if (source === undefined || model === undefined) {
      return null;
    }
    return { source: id, model: modelId, name: nameOf(source, model), ...(model.contextTokens === undefined ? {} : { contextTokens: model.contextTokens }), ...(source.leavesComputer ? {} : { local: true }) };
  }

  /** Every model for the list, and the chosen one also while its plugin is not there. */
  rows(picked: PluginModelPick | null): readonly PluginModelRow[] {
    const rows = [...this.sources.values()].flatMap(({ source }) => this.modelsOf(source).map((model) => rowOf(source, model)));
    if (picked === null || rows.some(({ id }) => id === pluginModelId(picked))) {
      return rows;
    }
    return [...rows, { id: pluginModelId(picked), name: picked.name, unavailable: i18n.t('conversation.model.plugin_gone', { name: picked.name }), cannot: {} }];
  }

  list(): readonly ModelSourceRow[] {
    return [...this.sources.values()].map(({ source: { id, name, leavesComputer } }) => ({ id, name, leavesComputer }));
  }

  private modelsOf(source: ModelSource): readonly SourceModel[] {
    try {
      return source.models();
    } catch (error) {
      this.log(`the models "${source.id}" could not be listed: ${String(error)}`);
      return [];
    }
  }

  private changed(): void {
    this.listeners.forEach((listener) => listener());
  }
}

const nameOf = (source: ModelSource, model: SourceModel): string => `${model.name} · ${source.name}`;

const reason = (can: ModelCan): string | undefined => (can === true ? undefined : can);

function rowOf(source: ModelSource, model: SourceModel): PluginModelRow {
  const why = { tools: reason(model.tools), pictures: reason(model.pictures), pdfs: reason(model.pdfs) };
  return {
    id: pluginModelId({ source: source.id, model: model.id }),
    name: nameOf(source, model),
    ...(model.account === undefined ? {} : { account: model.account }),
    ...(model.unavailable === undefined ? {} : { unavailable: model.unavailable }),
    cannot: Object.fromEntries(Object.entries(why).filter(([, words]) => words !== undefined)),
  };
}

/** What a model can do, as every caller of a provider asks it; null: the chosen one is not there. */
export function capabilitiesOf(model: SourceModel | null): LlmCapabilities {
  const levels = model === null || typeof model.efforts === 'string' ? [] : EFFORT_LEVELS.filter((level) => model.efforts.includes(level));
  return {
    tools: model?.tools === true,
    streaming: true,
    sessions: false,
    modelListing: false,
    imageAttachments: model?.pictures === true,
    ...(model?.pdfs === true ? { pdfAttachments: true as const } : {}),
    ...(levels.length === 0 ? {} : { effort: 'default' as const, efforts: levels }),
    ...(typeof model?.efforts === 'string' ? { noEffort: model.efforts } : {}),
  };
}
