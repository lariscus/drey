import { describe, expect, it } from 'vitest';
import type { ChatCallOptions } from './chat-engine';
import { sdkChatOptions } from './sdk-chat-options';

const noop = (): void => undefined;

/** Every option the engine can name, each set: `Required` makes a new option of the engine a compile error here. */
const ALL: Required<NonNullable<ChatCallOptions>> = {
  taskId: 't-1',
  vaultTools: true,
  vaultToolsScope: ['v1'],
  vaultToolsFiles: [{ vaultId: 'v1', path: 'concepts/a.md' }],
  vaultToolsExclude: ['vault_comment_reply'],
  vaultToolsAuthor: 'Architect review',
  vaultToolsPictures: true,
  vaultToolsChanges: 'write',
  vaultToolsErrand: { vaultId: 'v', path: 'a.md', line: '!fennek x', at: 0, nth: 0, of: 1 },
  onVaultChange: noop,
  externalTools: true,
  askForPicture: async () => false,
  webTabs: { chat: 'chats/a.md', page: noop, typed: () => [] },
  repoTools: true,
  finalTools: ['build'],
  toolGroups: ['writes'],
  guides: true,
  away: true,
  abilities: { guidesRead: [], pointed: false, onAsk: noop, onDone: noop },
  sessionRef: 's-1',
  attachments: [],
  onDelta: noop,
  onReasoning: noop,
  maxOutputTokens: 4096,
  tools: [],
  onToolCall: () => Promise.resolve(''),
  maxToolRounds: 3,
  promptCache: true,
  effort: 'medium',
  onToolEvent: noop,
  vaultToolsReadPrivate: noop,
  vaultToolsBound: () => true,
  vaultToolsForeign: () => [],
  vaultToolsReadForeign: noop,
  vetExternalCall: () => null,
  vaultToolsWorkedIn: () => undefined,
};

describe('sdkChatOptions (req-581)', () => {
  it('hands on every option the engine names: none is lost on the way to ctx.llm', () => {
    expect(Object.keys(sdkChatOptions(ALL)).sort()).toEqual(Object.keys(ALL).sort());
  });

  it("D-309: a review pass's profile signs the call's comments (req-698)", () => {
    expect(sdkChatOptions({ taskId: 't', vaultToolsAuthor: 'UX review' })).toMatchObject({ vaultToolsAuthor: 'UX review' });
  });

  it('leaves out what the engine did not name', () => {
    expect(sdkChatOptions({ taskId: 't' })).toEqual({ taskId: 't' });
  });
});
