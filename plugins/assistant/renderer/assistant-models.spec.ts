import { describe, expect, it } from 'vitest';
import type { DreyPluginApi, LlmModelListing } from '../../../shared/plugin-api/renderer';
import { AssistantModels, modelsOf } from './assistant-models';

function fakeApi(model: string | null, listing: LlmModelListing) {
  const config = { llm: { model, provider: 'local' } };
  const chosen: unknown[] = [];
  let lists = 0;
  let capabilities: (() => void) | null = null;
  const api = {
    i18n: { t: (key: string) => key },
    appConfig: { get: async () => config },
    llm: {
      chooseModel: async (next: string | null) => {
        chosen.push(next);
        config.llm.model = next;
      },
      listModels: async () => {
        lists++;
        return listing;
      },
      onCapabilitiesChanged: (listener: () => void) => {
        capabilities = listener;
        return () => undefined;
      },
    },
  } as unknown as DreyPluginApi;
  return { api, config, chosen, lists: () => lists, configWritten: () => capabilities?.() };
}

const LISTING: LlmModelListing = { providerLabel: 'LM Studio (local)', modelListing: true, models: ['qwen3', 'gemma'], error: null };

describe("the Assistant's model menu as a responder's (req-880, SDK 1.161)", () => {
  it('the configured model over the list, typed ids allowed, the provider as the head; a typed id is kept as a row', () => {
    expect(modelsOf('gemma', LISTING)).toEqual({ options: [{ id: 'qwen3', label: 'qwen3' }, { id: 'gemma', label: 'gemma' }], selected: 'gemma', typed: true, source: 'LM Studio (local)' });
    expect(modelsOf('llama-3', LISTING).options.map((option) => option.id)).toEqual(['qwen3', 'gemma', 'llama-3']);
    expect(modelsOf(null, { ...LISTING, models: [], error: 'unreachable' })).toEqual({ options: [], selected: null, typed: true, source: 'LM Studio (local)', note: 'unreachable' });
    expect(modelsOf('gemma', null)).toEqual({ options: [{ id: 'gemma', label: 'gemma' }], selected: 'gemma', typed: true });
  });

  it('lists the provider only when the menu opens; the button reads what is kept', async () => {
    const fake = fakeApi('gemma', LISTING);
    const responder = new AssistantModels(fake.api).responder();
    expect((await responder.models!({ id: null }))?.selected).toBe('gemma');
    expect(fake.lists()).toBe(0);
    expect((await responder.models!({ id: null }, { fresh: true }))?.options).toHaveLength(2);
    expect(fake.lists()).toBe(1);
  });

  it('a pick chooses the model of the connection (an empty one clears it); an effort is refused', async () => {
    const fake = fakeApi('gemma', LISTING);
    const responder = new AssistantModels(fake.api).responder();
    await responder.choose!({ id: null }, { model: ' qwen3 ' });
    await responder.choose!({ id: null }, { model: null });
    expect(fake.chosen).toEqual(['qwen3', null]);
    await expect(responder.choose!({ id: null }, { effort: 'high' })).rejects.toThrow('assistant.composer.effort_refused');
  });

  it('a config write elsewhere drops the kept model', async () => {
    const fake = fakeApi('gemma', LISTING);
    const models = new AssistantModels(fake.api);
    models.watch();
    expect((await models.models(false)).selected).toBe('gemma');
    fake.config.llm.model = 'qwen3';
    expect((await models.models(false)).selected).toBe('gemma');
    fake.configWritten();
    expect((await models.models(false)).selected).toBe('qwen3');
  });
});
