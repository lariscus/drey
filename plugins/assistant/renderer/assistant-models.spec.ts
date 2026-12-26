import { describe, expect, it } from 'vitest';
import type { DreyPluginApi, LlmModelListing } from '../../../shared/plugin-api/renderer';
import type { EffortLevel, EffortUse } from '../../../shared/llm';
import { AssistantModels, modelsOf } from './assistant-models';
import { EffortPicks } from './effort-picks';

function fakeApi(model: string | null, listing: LlmModelListing, files: Readonly<Record<string, string>> = {}) {
  const takes: { effort: EffortUse | undefined } = { effort: undefined };
  const config = { llm: { model, provider: 'local' } };
  const chosen: unknown[] = [];
  let lists = 0;
  let capabilities: (() => void) | null = null;
  const api = {
    i18n: { t: (key: string) => key },
    appConfig: { get: async () => config },
    vault: { readFile: async (path: string) => (path in files ? { content: files[path]! } : Promise.reject(new Error('missing'))) },
    llm: {
      capabilities: async () => ({ effort: takes.effort }),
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
  const picks = new EffortPicks();
  const now: { effort: EffortLevel } = { effort: 'medium' };
  return { models: new AssistantModels(api, picks, () => now.effort), picks, now, takes, config, chosen, lists: () => lists, configWritten: () => capabilities?.() };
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
    const responder = fake.models.responder();
    expect((await responder.models!({ id: null }))?.selected).toBe('gemma');
    expect(fake.lists()).toBe(0);
    expect((await responder.models!({ id: null }, { fresh: true }))?.options).toHaveLength(2);
    expect(fake.lists()).toBe(1);
  });

  it('a pick chooses the model of the connection (an empty one clears it)', async () => {
    const fake = fakeApi('gemma', LISTING);
    const responder = fake.models.responder();
    await responder.choose!({ id: null }, { model: ' qwen3 ' });
    await responder.choose!({ id: null }, { model: null });
    expect(fake.chosen).toEqual(['qwen3', null]);
  });

  it('the effort section shows only while the model takes a level, Default named only where one is sent', async () => {
    const fake = fakeApi('gemma', LISTING);
    const responder = fake.models.responder();
    expect((await responder.models!({ id: null }))?.effort).toBeUndefined();
    fake.takes.effort = 'picked';
    expect((await responder.models!({ id: null }))?.effort).toEqual({ options: ['low', 'medium', 'high'].map((id) => ({ id, label: `assistant.effort.${id}` })), selected: null });
    fake.takes.effort = 'default';
    expect((await responder.models!({ id: null }))?.effort?.default).toBe('assistant.effort.medium');
    fake.now.effort = 'high';
    expect((await responder.models!({ id: null }))?.effort?.default).toBe('assistant.effort.high');
  });

  it('a level is picked for one chat: it waits for the next message, and the chat keeps it after that', async () => {
    const fake = fakeApi('gemma', LISTING, { 'chats/a.md': '---\nkind: chat\neffort: low\n---\n' });
    fake.takes.effort = 'default';
    const responder = fake.models.responder();
    const selected = async (id: string): Promise<string | null | undefined> => (await responder.models!({ id }))?.effort?.selected;
    expect([await selected('chats/a.md'), await selected('chats/gone.md')]).toEqual(['low', null]);
    await responder.choose!({ id: 'chats/a.md' }, { effort: 'high' });
    expect([await selected('chats/a.md'), await selected('chats/gone.md')]).toEqual(['high', null]);
    await responder.choose!({ id: 'chats/a.md' }, { effort: null });
    expect(await selected('chats/a.md')).toBeNull();
    fake.picks.carried({ id: 'chats/a.md' }, null);
    expect(await selected('chats/a.md')).toBe('low');
    await expect(responder.choose!({ id: 'chats/a.md' }, { effort: 'max' })).rejects.toThrow('assistant.composer.effort_refused');
  });

  it('a config write elsewhere drops the kept model', async () => {
    const fake = fakeApi('gemma', LISTING);
    const models = fake.models;
    models.watch();
    expect((await models.models(false)).selected).toBe('gemma');
    fake.config.llm.model = 'qwen3';
    expect((await models.models(false)).selected).toBe('gemma');
    fake.configWritten();
    expect((await models.models(false)).selected).toBe('qwen3');
  });
});
