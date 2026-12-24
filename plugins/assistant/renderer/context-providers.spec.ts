import { describe, expect, it } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host, which owns the catalog at runtime
import { i18n } from '../../../shared/i18n';
import type { ContextDraft, DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { DOCUMENT_CHATS, documentChatsProvider } from './context-providers';

const draft = (options: Record<string, unknown>, text = 'where is the gateway?'): ContextDraft => ({ responderId: 'tickets.mc', conversation: { id: null }, text, on: [DOCUMENT_CHATS], options });

describe("the Assistant's context providers (req-883)", () => {
  it('names the chats on the document, twenty at most', async () => {
    const chats = Array.from({ length: 25 }, (_, i) => ({ path: `chats/${i}.md`, title: `Chat ${i}` }));
    const [block] = await documentChatsProvider({ i18n } as unknown as DreyPluginApi).gather(draft({ [DOCUMENT_CHATS]: chats }));
    expect(block?.text.split('\n')).toHaveLength(21);
    expect(block?.text.split('\n')[1]).toBe('- chats/0.md — Chat 0');
    expect(await documentChatsProvider({ i18n } as unknown as DreyPluginApi).gather(draft({}))).toEqual([]);
    expect(documentChatsProvider({ i18n } as unknown as DreyPluginApi).label).toBe('the chats on this document');
  });
});
