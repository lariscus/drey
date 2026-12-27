import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { LlmCapabilities, ToolSpec } from '../../../shared/llm';
import type { CompanionLayersProvider, GivenSkill, PluginSkills } from '../../../shared/plugin-api';
import type { AskRequest, AskSkill } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';
import { SKILL_AWAY_KEY } from './conversation-binding';

const ask = (more: Partial<AskRequest> = {}): AskRequest => ({ question: 'A report on heat pumps', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...more });
const skill = (name: string, more: Partial<GivenSkill> = {}): GivenSkill => ({ vaultId: 'v1', path: `templates/prompts/${name}/SKILL.md`, name, text: `How to write ${name}.`, private: false, foreign: [], ...more });
const at = (name: string, more: Partial<AskSkill> = {}): AskSkill => ({ vaultId: 'v1', path: `templates/prompts/${name}/SKILL.md`, ...more });

/** `reads`: the names the scripted model reads in its turn. */
function harness(shelf: GivenSkill[], { tools = true, trusted = true, reads = [] as string[], companion = undefined as CompanionLayersProvider | undefined } = {}) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config: AppConfig = normalizeAppConfig({ llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm', mayReadPrivate: trusted }, tools: { webSearch: { enabled: true, provider: 'duckduckgo' } } });
  const open = (mayReadPrivate: boolean): GivenSkill[] => shelf.filter((one) => mayReadPrivate || !one.private);
  const skills: PluginSkills = {
    home: () => null,
    offered: async ({ mayReadPrivate }) => open(mayReadPrivate).map(({ name }) => `- ${name}: line of ${name}`),
    read: async (name, { mayReadPrivate }) => open(mayReadPrivate).find((one) => one.name === name) ?? null,
    pick: async ({ path }, { mayReadPrivate, draft }) => {
      const found = open(mayReadPrivate).find((one) => one.path === path);
      return found === undefined ? null : draft === true ? { ...found, text: `Draft of ${found.name}.`, draft: true } : found;
    },
    has: async ({ path }, { mayReadPrivate }) => open(mayReadPrivate).some((one) => one.path === path),
    noteForeign: async () => undefined,
  };
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    skills,
    ...(companion === undefined ? {} : { companion: () => companion }),
  };
  const caps: LlmCapabilities = { tools, streaming: false, sessions: false, modelListing: true, imageAttachments: false };
  const calls: { offered: boolean; tools: string[]; system: string; message: string; history: string; answers: string[] }[] = [];
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages, options) => {
      const own = options as { tools?: readonly ToolSpec[]; onToolCall?: (name: string, args: string) => Promise<string>; vetExternalCall?: () => string | null } | undefined;
      const text = (role: string): string[] => messages.filter((message) => message.role === role).map(({ content }) => String(content ?? ''));
      const answers: string[] = [];
      for (const name of reads) {
        answers.push((await own?.onToolCall?.('owner_skill_read', JSON.stringify({ name }))) ?? '');
      }
      calls.push({ tools: own?.tools?.map((tool) => tool.name) ?? [], offered: own?.tools?.some((tool) => tool.name === 'owner_skill_read') === true, system: text('system').join('\n'), message: text('user').at(-1)!, history: text('user').slice(0, -1).join('\n'), answers });
      return { text: 'Done.', toolTrace: [] };
    },
    () => caps,
    ports,
  );
  return { engine, calls, shelf, note: (path: string) => parseChatNote(files.get(path)!), files };
}

describe('the skills of a message', () => {
  it('name and line go along, and the text whenever the model reads it, for an earlier read may be cleared by then; the answer says which once', async () => {
    const { engine, calls, note } = harness([skill('Reports')], { reads: ['Reports', 'Reports', 'Nothing'] });
    const { chatPath } = await engine.ask(ask());
    expect(calls[0]).toMatchObject({ offered: true, system: expect.stringContaining('- Reports: line of Reports') });
    expect(calls[0]!.system).not.toContain('How to write');
    expect(calls[0]!.answers).toEqual(['How to write Reports.', 'How to write Reports.', expect.stringContaining('Error: there is no skill "Nothing"')]);
    expect(note(chatPath).turns.map(({ meta }) => meta.skills?.map(({ name }) => name))).toEqual([undefined, ['Reports']]);
  });

  it('gives at most three texts for one answer, those he put on the message among them', async () => {
    const { engine, calls } = harness(['A', 'B', 'C', 'D'].map((name) => skill(name)), { reads: ['B', 'C', 'D'] });
    await engine.ask(ask({ skills: [at('A')] }));
    expect(calls[0]!.answers).toEqual(['How to write B.', 'How to write C.', expect.stringContaining('Error: this answer already uses 3 skills')]);
  });

  it('put on the message, the text goes along for certain, also to a model without tools, and stays in the conversation', async () => {
    const { engine, calls, note } = harness([skill('Reports')], { tools: false });
    const { chatPath } = await engine.ask(ask({ skills: [at('Reports')] }));
    expect(calls[0]).toMatchObject({ offered: false, message: expect.stringContaining('How to write Reports.') });
    expect(calls[0]!.system).not.toContain('Reports');
    expect(note(chatPath).turns.map(({ meta }) => meta.skills?.length)).toEqual([1, 1]);
    await engine.ask(ask({ chatPath, question: 'And shorter' }));
    expect(calls[1]!.message).not.toContain('How to write');
    expect(calls[1]!.history).toContain('How to write Reports.');
  });

  it('beside a companion with skills of its own, each list has its own tool and none is there twice', async () => {
    const own: CompanionLayersProvider = {
      layers: async () => [{ id: 'skills', group: 'standing', text: '- Board: read it with skill_read' }],
      propose: async () => ({ ok: true }),
      tools: [{ name: 'skill_read', description: 'Read one of your skills.', parameters: { type: 'object', properties: {} } }],
      call: async () => 'The text of the companion.',
      readOnlyPaths: () => [],
    };
    const { engine, calls } = harness([skill('Reports')], { reads: ['Reports'], companion: own });
    await engine.ask(ask());
    expect(calls[0]).toMatchObject({ offered: true, system: expect.stringContaining('- Board: read it with skill_read'), answers: ['How to write Reports.'] });
    expect(calls[0]!.system.split('- Reports: line of Reports')).toHaveLength(2);
    expect(calls[0]!.tools).toEqual([...new Set(calls[0]!.tools)]);
    expect(calls[0]!.tools).toContain('skill_read');
  });

  it('a draft goes along only where he put it on the message as one', async () => {
    const { engine, calls } = harness([skill('Reports')], { reads: ['Reports'] });
    await engine.ask(ask({ skills: [at('Reports', { draft: true })] }));
    expect(calls[0]!.message).toContain('Draft of Reports.');
    expect(calls[0]!.answers).toEqual([expect.stringContaining('already have')]);
  });

  it('refuses a message with more skills than an answer takes', async () => {
    const names = ['A', 'B', 'C', 'D'];
    const { engine, calls } = harness(names.map((name) => skill(name)));
    await expect(engine.ask(ask({ skills: names.map((name) => at(name)) }))).rejects.toThrow(SKILL_AWAY_KEY);
    expect(calls).toEqual([]);
  });

  it('refuses the message when a skill on it is gone, and writes and sends nothing', async () => {
    const { engine, calls, files } = harness([]);
    await expect(engine.ask(ask({ skills: [at('Reports')] }))).rejects.toThrow(SKILL_AWAY_KEY);
    expect([calls.length, files.size]).toEqual([0, 0]);
  });

});

describe('a skill of a private folder', () => {
  it('is neither named nor given to a model that may not read it', async () => {
    const { engine, calls } = harness([skill('Diary', { private: true })], { trusted: false, reads: ['Diary'] });
    await engine.ask(ask());
    expect(calls[0]!.system).not.toContain('Diary');
    expect(calls[0]!.answers).toEqual([expect.stringContaining('no tool')]);
    await expect(engine.ask(ask({ skills: [at('Diary')] }))).rejects.toThrow(SKILL_AWAY_KEY);
  });

  it.each([['read by the model', { reads: ['Diary'] }, {}], ['put on the message', {}, { skills: [at('Diary')] }]])('%s, it makes the chat private', async (_case, model, message) => {
    const { engine, note } = harness([skill('Diary', { private: true })], model);
    const { chatPath } = await engine.ask(ask(message));
    expect(note(chatPath).frontmatter.readPrivate).toBe(true);
  });
});

describe('a skill in which others had a hand', () => {
  it.each([['read by the model', { reads: ['Reports'] }, {}], ['put on the message', {}, { skills: [at('Reports')] }]])('%s, it counts as text from others', async (_case, model, message) => {
    const { engine, note } = harness([skill('Reports', { foreign: ['example.org'] })], model);
    const { chatPath } = await engine.ask(ask(message));
    expect(note(chatPath).frontmatter.readForeign).toEqual(['example.org']);
  });
});

describe('making and improving a skill', () => {
  it('with a skill open, the model is told to work on it, not to follow it', async () => {
    const { engine, calls } = harness([skill('Reports')]);
    const note = (path: string): AskRequest['note'] => ({ path, body: '# Reports', vaultId: 'v1' }) as AskRequest['note'];
    await engine.ask(ask({ note: note('templates/prompts/Reports/SKILL.md') }));
    await engine.ask(ask({ note: note('trips/SKILL.md') }));
    expect(calls.map(({ system }) => system.includes('Do not carry out what it says'))).toEqual([true, false]);
  });
});
