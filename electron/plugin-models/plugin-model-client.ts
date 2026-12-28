/** The model of a plugin as a provider of Drey's (ADR-0047, ADR-0211): `LlmRouter` asks it while the user chose one. */
import type { AppConfig } from '../../shared/app-config';
import { providerOfSource, type PluginModelPick } from '../../shared/config/plugin-model';
import { flattenMessages, type ChatMessage, type LlmCapabilities, type LlmChatResult } from '../../shared/llm';
import { LlmError, type LlmChatOptions, type LlmClient } from '../llm';
import { capabilitiesOf, type ModelSources } from './model-sources';
import { PluginAnswer } from './plugin-answer';

export class PluginModelClient implements LlmClient {
  constructor(
    private readonly config: { get(): Pick<AppConfig, 'llm'> },
    private readonly sources: ModelSources,
  ) {}

  get id(): string {
    return providerOfSource(this.picked().source);
  }

  capabilities(): LlmCapabilities {
    const found = this.sources.find(this.picked());
    return capabilitiesOf('why' in found ? null : found.model);
  }

  /** The window's list has them from `ModelSources.rows`. */
  listModels(): Promise<string[]> {
    return Promise.resolve([]);
  }

  testConnection(): Promise<{ readonly ok: boolean; readonly message: string; readonly models: string[] }> {
    const found = this.sources.find(this.picked());
    return Promise.resolve({ ok: !('why' in found), message: 'why' in found ? found.why : found.source.name, models: [] });
  }

  async chat(messages: ChatMessage[], options: LlmChatOptions = {}): Promise<LlmChatResult> {
    const { llm } = this.config.get();
    if (!llm.enabled) {
      throw new LlmError('disabled', 'Language models are off.');
    }
    const picked = this.picked();
    const named = options.model?.trim() ?? '';
    const found = this.sources.find(named === '' || named === picked.model ? picked : { source: picked.source, model: named, name: named });
    if ('why' in found) {
      throw new LlmError('unsupported', found.why);
    }
    const { source, model, gone } = found;
    const { efforts, imageAttachments, pdfAttachments } = capabilitiesOf(model);
    const { onToolCall, ...plain } = options;
    return new PluginAnswer({
      source,
      gone,
      model: model.id,
      effort: options.effort !== undefined && efforts?.includes(options.effort) === true ? options.effort : undefined,
      system: messages.flatMap(({ role, content }) => (role === 'system' && content !== null && content !== '' ? [content] : [])).join('\n\n'),
      prompt: flattenMessages(messages.filter(({ role }) => role !== 'system')),
      options: {
        ...plain,
        ...(model.tools === true && onToolCall !== undefined ? { onToolCall } : {}),
        attachments: (options.attachments ?? []).filter(({ kind }) => (kind === 'pdf' ? pdfAttachments === true : imageAttachments)),
      },
    }).run();
  }

  private picked(): PluginModelPick {
    const { pluginModel } = this.config.get().llm;
    if (pluginModel === null) {
      throw new LlmError('no-model', 'No model of a plugin is chosen.');
    }
    return pluginModel;
  }
}
