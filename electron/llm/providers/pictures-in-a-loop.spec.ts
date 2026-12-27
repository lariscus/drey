import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatAttachment, ChatMessage, ToolSpec } from '../../../shared/llm';
import { installFakeFetch, streamReply, type FakeFetch } from '../../testing/fake-fetch';
import { clientOf, DIALECTS } from './dialects.testing';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/** Pictures stay on the owner's turn in every round of a tool loop, the closing one included. */
const TOOL: ToolSpec = { name: 'vault_read', description: 'Reads', parameters: { type: 'object', properties: {} } };
const PICTURE: ChatAttachment = { kind: 'image', mediaType: 'image/png', base64: 'QUJD' };
const TALK: ChatMessage[] = [
  { role: 'system', content: 'Rules' },
  { role: 'user', content: 'Before' },
  { role: 'assistant', content: 'Yes' },
  { role: 'user', content: 'What is on it?' },
];

let fake: FakeFetch | null = null;
afterEach(() => {
  fake?.restore();
  fake = null;
});

interface Wire {
  readonly role: string;
  readonly content: string | readonly { readonly type: string }[];
}

/** The words of the messages that carry a picture. */
const pictured = (body: Record<string, unknown> | null): string[] =>
  (body?.['messages'] as Wire[])
    .filter(({ content }) => Array.isArray(content) && content.some((part: { type: string }) => part.type.startsWith('image')))
    .map(({ content }) => (content as readonly { type: string; text?: string }[]).find((part) => part.type === 'text')?.text ?? '');

describe.each(DIALECTS)('the pictures of a call on $name', (dialect) => {
  it.each([false, true])('ride every round on the turn they came with (prompt cache: %s)', async (promptCache) => {
    fake = installFakeFetch([streamReply([dialect.call('vault_read')]), streamReply([dialect.call('vault_read')]), streamReply([dialect.text('A cat.'), dialect.end()])]);
    const result = await clientOf(dialect).client.chat(TALK, {
      promptCache,
      attachments: [PICTURE],
      tools: [TOOL],
      maxToolRounds: 1,
      onToolCall: async () => 'text',
      onDelta: () => undefined,
    });
    expect(result).toMatchObject({ text: 'A cat.', toolBudgetExhausted: true });
    expect(fake.requests.map((request) => pictured(request.body))).toEqual([['What is on it?'], ['What is on it?'], ['What is on it?']]);
  });

  it.each([false, true])('of a tool come right after its answer, stay for the later rounds and are not kept (prompt cache: %s)', async (promptCache) => {
    fake = installFakeFetch([streamReply([dialect.call('vault_read')]), streamReply([dialect.call('vault_read')]), streamReply([dialect.text('A cat.'), dialect.end()])]);
    const answers = [{ text: 'Shown.', pictures: [PICTURE] }, 'text'];
    const result = await clientOf(dialect).client.chat(TALK, { promptCache, tools: [TOOL], onToolCall: async () => answers.shift() ?? '', onDelta: () => undefined });
    const bodies = fake.requests.map(({ body }) => JSON.stringify(body));
    expect(bodies.map((body) => body.split('QUJD').length - 1)).toEqual([0, 1, 1]);
    expect(bodies[1]!.indexOf('Shown.')).toBeLessThan(bodies[1]!.indexOf('QUJD'));
    expect(bodies[1]).not.toContain('"pictures"');
    expect(JSON.stringify(result.toolTrace)).not.toContain('QUJD');
    expect(result.toolTrace).toHaveLength(4);
  });

  it('ride a turn without words', async () => {
    fake = installFakeFetch([streamReply([dialect.text('A cat.'), dialect.end()])]);
    await clientOf(dialect).client.chat([{ role: 'user', content: '' }], { attachments: [PICTURE], onDelta: () => undefined });
    expect(JSON.stringify(fake.requests[0]!.body)).toContain('QUJD');
  });
});
