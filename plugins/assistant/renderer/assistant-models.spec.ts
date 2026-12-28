import { describe, expect, it } from 'vitest';
import type { DreyPluginApi, LlmModelListing, ProfileSettings } from '../../../shared/plugin-api/renderer';
import type { EffortLevel, EffortUse } from '../../../shared/llm';
import { AssistantModels, modelsOf } from './assistant-models';
import { EffortPicks } from './effort-picks';
import { ProfilePicks } from './profile-picks';

const LOCAL = { provider: 'local', baseUrl: '' };

function fakeApi(model: string | null, listing: LlmModelListing, files: Readonly<Record<string, string>> = {}) {
  const takes: { effort: EffortUse | undefined; efforts?: readonly EffortLevel[]; noEffort?: string } = { effort: undefined };
  const pia: ProfileSettings = { id: 'pia', name: 'Pia', model: null, effort: 'medium', web: true };
  const config: { llm: { model: string | null; connection: { provider: string; baseUrl: string }; modelName?: string }; profiles: { default: string; all: ProfileSettings[] } } = { llm: { model, connection: LOCAL }, profiles: { default: 'pia', all: [pia] } };
  const asked: unknown[] = [];
  const main: { modelName?: string; refused?: string } = {};
  let lists = 0;
  let capabilities: (() => void) | null = null;
  const api = {
    i18n: { t: (key: string) => key },
    appConfig: { get: async () => config },
    vault: { readFile: async (path: string) => (path in files ? { content: files[path]! } : Promise.reject(new Error('missing'))) },
    backend: {
      invoke: async (_channel: string, as: unknown) => {
        asked.push(as);
        return main.refused === undefined ? { capabilities: { ...takes }, ...(main.modelName === undefined ? {} : { modelName: main.modelName }) } : { refused: main.refused };
      },
    },
    llm: {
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
  const profiles = new ProfilePicks();
  const now: { effort: EffortLevel } = { effort: 'medium' };
  return { models: new AssistantModels(api, { effort: picks, profiles }, (ofProfile) => (ofProfile === 'medium' ? now.effort : ofProfile)), picks, profiles, now, takes, config, asked, main, lists: () => lists, configWritten: () => capabilities?.() };
}

const I18N = { t: (key: string, params?: Record<string, unknown>) => `${key}${params === undefined ? '' : ` ${String(params['reason'])}`}` } as unknown as DreyPluginApi['i18n'];
const LISTING: LlmModelListing = { providerLabel: 'LM Studio (local)', modelListing: true, models: ['qwen3', 'gemma'], error: null };

describe("the Assistant's model menu as a responder's (req-880, SDK 1.161)", () => {
  it('the configured model over the list, typed ids allowed, the provider as the head; a typed id is kept as a row', () => {
    expect(modelsOf(I18N, { model: 'gemma' }, LISTING)).toEqual({ options: [{ id: 'qwen3', label: 'qwen3' }, { id: 'gemma', label: 'gemma' }], selected: 'gemma', typed: true, source: 'LM Studio (local)' });
    expect(modelsOf(I18N, { model: 'llama-3' }, LISTING).options.map((option) => option.id)).toEqual(['qwen3', 'gemma', 'llama-3']);
    expect(modelsOf(I18N, { model: null }, { ...LISTING, models: [], error: 'unreachable' })).toEqual({ options: [], selected: null, typed: true, source: 'LM Studio (local)', note: 'unreachable' });
    expect(modelsOf(I18N, { model: 'gemma' }, null)).toEqual({ options: [{ id: 'gemma', label: 'gemma' }], selected: 'gemma', typed: true });
  });

  it('lists the provider only when the menu opens; the button reads what is kept', async () => {
    const fake = fakeApi('gemma', LISTING);
    const responder = fake.models.responder();
    expect((await responder.models!({ id: null }))?.default?.label).toBe('gemma');
    expect(fake.lists()).toBe(0);
    expect((await responder.models!({ id: null }, { fresh: true }))?.options).toHaveLength(2);
    expect(fake.lists()).toBe(1);
  });

  it('a model is picked for the one chat, as its note keeps it, and typed ids lose their spaces', async () => {
    const fake = fakeApi('gemma', LISTING, { 'chats/a.md': '---\nkind: chat\npickedModel: llama\npickedProvider: local\n---\n' });
    const responder = fake.models.responder();
    const selected = async (id: string | null) => (await responder.models!({ id }))?.selected;
    expect([await selected(null), await selected('chats/a.md')]).toEqual([null, 'llama']);
    await responder.choose!({ id: null }, { model: ' qwen3 ' });
    await responder.choose!({ id: 'chats/a.md' }, { model: null });
    expect([await selected(null), await selected('chats/a.md')]).toEqual(['qwen3', null]);
    expect(fake.asked.at(-2)).toEqual({ profile: 'pia', model: { id: 'qwen3', ...LOCAL } });
    expect(fake.profiles.shown({ id: 'chats/a.md' })).toMatchObject({ profile: 'pia', model: null });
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
    fake.models.watch();
    const own = async () => (await fake.models.models({ id: null })).default?.label;
    expect(await own()).toBe('gemma');
    fake.config.llm = { model: 'qwen3', connection: LOCAL };
    fake.configWritten();
    expect(await own()).toBe('qwen3');
  });

  it('models of plugins stand after the provider’s, with account, reasons and the name on the button', async () => {
    const id = 'plugin:crew/sonnet';
    const listing: LlmModelListing = { ...LISTING, pluginModels: [{ id, name: 'Sonnet 5.5 · Claude Code', account: 'work', cannot: {} }, { id: 'plugin:crew/old', name: 'Old', unavailable: 'Not signed in.', cannot: { pdfs: 'too old' } }] };
    expect(modelsOf(I18N, { model: id, name: 'Sonnet 5.5 · Claude Code' }, listing)).toMatchObject({
      options: [{ id: 'qwen3' }, { id: 'gemma' }, { id, label: 'Sonnet 5.5 · Claude Code', detail: 'work' }, { label: 'Old', lacks: ['assistant.model.cannot.pdfs too old'], unavailable: 'Not signed in.' }],
      selected: id,
    });
    const fake = fakeApi(id, listing);
    fake.main.modelName = 'Sonnet 5.5 · Claude Code';
    await fake.models.choose({ id: null }, { model: id });
    expect((await fake.models.models({ id: null })).options).toEqual([{ id, label: 'Sonnet 5.5 · Claude Code', detail: '' }]);
  });

  it('a level the model does not take is greyed and never stands as picked; without any, the reason stands over all', async () => {
    const fake = fakeApi('gemma', LISTING, { 'chats/a.md': '---\nkind: chat\neffort: medium\n---\n' });
    Object.assign(fake.takes, { effort: 'default', efforts: ['low', 'high'] });
    const effort = async () => (await fake.models.responder().models!({ id: 'chats/a.md' }))?.effort;
    expect(await effort()).toEqual({ options: [{ id: 'low', label: 'assistant.effort.low' }, { id: 'medium', label: 'assistant.effort.medium', unavailable: 'assistant.effort.not_taken' }, { id: 'high', label: 'assistant.effort.high' }], selected: null });
    Object.assign(fake.takes, { effort: undefined, noEffort: 'It has no levels.' });
    expect(await effort()).toMatchObject({ unavailable: 'It has no levels.', selected: null });
  });
});

const PROOFREADER: ProfileSettings = { id: 'p2', name: 'Proofreader', model: 'plugin:crew/sonnet', modelName: 'Sonnet 5.5', effort: 'low', web: false };

describe('the profiles of a chat (ADR-0204)', () => {
  const withTwo = (files?: Readonly<Record<string, string>>) => {
    const fake = fakeApi('gemma', LISTING, files);
    fake.config.profiles.all.push(PROOFREADER);
    fake.takes.effort = 'default';
    return fake;
  };

  it('one alone is no choice; of two, the chat has the one of its note, and a deleted one stands there greyed with its reason, nothing in its place', async () => {
    expect((await fakeApi('gemma', LISTING).models.models({ id: null })).profiles).toBeUndefined();
    const fake = withTwo({ 'chats/a.md': '---\nkind: chat\nprofile: p2\n---\n', 'chats/b.md': '---\nkind: chat\nprofile: gone\n---\n' });
    expect(await fake.models.models({ id: 'chats/a.md' })).toMatchObject({ profiles: { selected: 'p2', default: 'pia', options: [{ label: 'Pia' }, { label: 'Proofreader' }] }, default: { label: 'Sonnet 5.5' }, selected: null, effort: { default: 'assistant.effort.low' } });
    const gone = await fake.models.models({ id: 'chats/b.md' });
    expect(gone).toEqual({ options: [], selected: null, profiles: { options: [{ id: 'gone', label: 'assistant.profile.gone', unavailable: 'assistant.profile.gone_why' }, { id: 'pia', label: 'Pia' }, { id: 'p2', label: 'Proofreader' }], selected: 'gone', default: 'pia' } });
    expect(fake.profiles.shown({ id: 'chats/b.md' })).toEqual({ profile: 'gone', model: null, web: false });
    expect(fake.profiles.shown({ id: 'chats/a.md' })).toEqual({ profile: 'p2', model: null, web: false, name: 'Proofreader' });
  });

  it('another profile brings its own model and effort, and counts for a message sent before the button was drawn again', async () => {
    const fake = withTwo();
    const chat = { id: null, newChat: 'n1' };
    await fake.models.models(chat);
    await fake.models.choose(chat, { model: 'qwen3' });
    await fake.models.choose(chat, { effort: 'high' });
    await fake.models.choose(chat, { profile: 'p2' });
    expect(fake.profiles.shown(chat)).toMatchObject({ profile: 'p2', model: null });
    expect(await fake.models.models(chat)).toMatchObject({ profiles: { selected: 'p2' }, selected: null, effort: { selected: null } });
    // A list of models that comes in late says nothing over the pick.
    const late = fake.models.models(chat, true);
    await fake.models.choose(chat, { profile: 'pia' });
    await fake.models.choose(chat, { profile: 'p2' });
    expect(fake.profiles.shown(chat)).toEqual({ profile: 'p2', model: null, web: false, name: 'Proofreader' });
    await late;
    expect(fake.profiles.shown(chat)).toMatchObject({ profile: 'p2', name: 'Proofreader' });
    fake.profiles.carried(chat, { profile: 'p2', model: null });
    expect(fake.profiles.waiting(chat)).toEqual({});
  });

  it('a model picked at another provider stands greyed with its reason, and the one of that name here can be picked', async () => {
    const fake = withTwo({ 'chats/a.md': '---\nkind: chat\npickedModel: qwen3\npickedProvider: other\n---\n' });
    fake.main.refused = 'Another provider is connected.';
    const menu = await fake.models.models({ id: 'chats/a.md' }, true);
    expect(menu).toMatchObject({ options: [{ label: 'qwen3', unavailable: 'Another provider is connected.' }, { id: 'qwen3' }, { id: 'gemma' }] });
    expect([menu.selected, menu.note]).toEqual([menu.options[0]!.id, undefined]);
    expect(fake.asked.at(-1)).toEqual({ profile: 'pia', model: { id: 'qwen3', provider: 'other', baseUrl: '' } });
    await fake.models.choose({ id: 'chats/a.md' }, { model: 'qwen3' });
    expect(fake.profiles.shown({ id: 'chats/a.md' })).toMatchObject({ model: { id: 'qwen3', ...LOCAL } });
  });

  it('a profile that cannot answer says why over the models', async () => {
    const fake = withTwo();
    fake.main.refused = 'Another provider is connected.';
    const menu = await fake.models.models({ id: null }, true);
    expect([menu.note, menu.effort]).toEqual(['Another provider is connected.', undefined]);
  });
});
