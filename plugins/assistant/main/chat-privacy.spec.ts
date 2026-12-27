import { describe, expect, it } from 'vitest';
import { readChatNoteFrontmatter, type ChatNoteTurn } from '../shared/chat-note';
import { chatPrivacy, type ChatPrivacyPorts } from './chat-privacy';

const CHAT = 'chats/2026/a.md';
const asked = (path?: string): ChatNoteTurn => ({ role: 'user', stamp: null, text: 'q', tool: [], attachments: path === undefined ? [] : [{ kind: 'note', path }], meta: {} }) as unknown as ChatNoteTurn;
const answered = (localOnly: boolean): ChatNoteTurn => ({ role: 'assistant', stamp: null, text: 'a', tool: [], attachments: [], meta: localOnly ? { localOnly: true } : {} }) as unknown as ChatNoteTurn;

/** Two vaults, `v1` active; `holds`: which of them hold the chat. */
function ports(turns: readonly ChatNoteTurn[], over: Partial<ChatPrivacyPorts> & { holds?: readonly string[]; marked?: boolean } = {}): ChatPrivacyPorts {
  const { holds = ['v1'], marked = false, ...rest } = over;
  return {
    vaults: async () => [{ id: 'v1', exists: true, active: true }, { id: 'v2', exists: true }],
    notesIn: async (vault, folder) => (holds.includes(vault) && folder === 'chats/2026' ? [CHAT] : []),
    note: async () => ({ frontmatter: { ...readChatNoteFrontmatter(''), ...(marked ? { readPrivate: true as const } : {}) }, turns: [...turns] }),
    readPrivate: () => false,
    lists: async () => [],
    judge: async (path) => ({ closed: null, private: path.startsWith('diary/') }),
    ...rest,
  };
}

describe('whether a chat note has read Private content (D-293)', () => {
  it('is private once an answer read a Private folder, or an earlier attachment lies in one', async () => {
    expect(await chatPrivacy(CHAT, ports([asked(), answered(false)]))).toBe('open');
    expect(await chatPrivacy(CHAT, ports([asked(), answered(true), asked(), answered(false)]))).toBe('private');
    expect(await chatPrivacy(CHAT, ports([asked('diary/d.md'), answered(false)]))).toBe('private');
  });

  it('is private where the note records the read of a turn that is not in it, or this run holds one the note does not', async () => {
    expect(await chatPrivacy(CHAT, ports([], { marked: true }))).toBe('private');
    expect(await chatPrivacy(CHAT, ports([], { readPrivate: (chat) => chat === CHAT }))).toBe('private');
  });

  it('is unknown while no folder is known at all: an empty list says nothing about a chat', async () => {
    expect(await chatPrivacy(CHAT, ports([], { holds: [], vaults: async () => [] }))).toBe('unknown');
  });

  it('is unknown while the lists cannot be read and a turn carried a file', async () => {
    const lists = (): Promise<unknown> => Promise.reject(new Error('unreadable'));
    expect(await chatPrivacy(CHAT, ports([asked('a.md'), answered(false)], { lists }))).toBe('unknown');
    expect(await chatPrivacy(CHAT, ports([asked(), answered(false)], { lists }))).toBe('open');
  });

  it('is gone only when no folder holds it: another workspace’s chat, or a folder that is away, is unknown', async () => {
    expect(await chatPrivacy(CHAT, ports([], { holds: [] }))).toBe('gone');
    expect(await chatPrivacy(CHAT, ports([], { holds: ['v2'] }))).toBe('unknown');
    expect(await chatPrivacy(CHAT, ports([], { holds: [], vaults: async () => [{ id: 'v1', exists: true, active: true }, { id: 'v2', exists: false }] }))).toBe('unknown');
  });
});
