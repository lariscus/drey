import { describe, expect, it } from 'vitest';
import type { ChatMessage } from './llm';
import { shortResults, tokensToClear } from './short-results';
import { capResult } from './result-cap';
import { untrustedBlock } from './untrusted-block';

const AGAIN = new Set(['vault_read', 'web_fetch', 'vault_look']);
const long = 'x'.repeat(5000);
const asks = (...calls: readonly (readonly [string, string, string?])[]): ChatMessage => ({
  role: 'assistant',
  content: null,
  tool_calls: calls.map(([id, name, args = '{}']) => ({ id, type: 'function', function: { name, arguments: args } })),
});
const answers = (id: string, content: string): ChatMessage => ({ role: 'tool', tool_call_id: id, content });

describe('shortResults', () => {
  it('names the tool and what it read, and that the call brings it again; the pairing stays', () => {
    const short = shortResults([asks(['c1', 'vault_read', '{"path":"projects/crane.md"}']), answers('c1', long)], AGAIN);
    expect([...short.keys()]).toEqual([1]);
    expect(short.get(1)).toEqual({ role: 'tool', tool_call_id: 'c1', content: '[Left out to save room: what vault_read {"path":"projects/crane.md"} answered. Call it again if you need it.]' });
  });

  it('keeps the beginning of what may not be repeated, and never says to call again', () => {
    const said = `Sent to the authority.\n${long}`;
    const content = shortResults([asks(['c1', 'web_page_use']), answers('c1', said)], AGAIN).get(1)?.content ?? '';
    expect(content.startsWith(said.slice(0, 500))).toBe(true);
    expect(content.length).toBeLessThan(700);
    expect(content).not.toMatch(/again/);
  });

  it('closes a marked block whose end it leaves out', () => {
    const content = shortResults([asks(['c1', 'web_page_open']), answers('c1', untrustedBlock('web', 'https://example.org', long))], AGAIN).get(1)?.content ?? '';
    expect(content).toMatch(/^<untrusted [^]*<\/untrusted>\n\[/);
  });

  it('never cuts a character in two', () => {
    const cut = shortResults([asks(['c1', 'web_page_use']), answers('c1', `${'x'.repeat(499)}\u{1F600}${long}`)], AGAIN).get(1)!.content!;
    expect(cut).toMatch(/^x{499}\n/);
    const line = shortResults([asks(['c1', 'vault_read', `${'x'.repeat(199)}\u{1F600}${long}`]), answers('c1', long)], AGAIN).get(1)!.content!;
    expect(line).toMatch(/x{199}…/);
    expect(capResult(`${'x'.repeat(19_799)}\u{1F600}${long}`)).toMatch(/^x{19799}\n/);
  });

  it('leaves words, short results and what it shortened itself as they are', () => {
    const messages: ChatMessage[] = [{ role: 'user', content: long }, { role: 'assistant', content: long }, asks(['c1', 'vault_read'], ['c2', 'web_page_use']), answers('c1', long), answers('c2', long), answers('c3', 'Changed.')];
    const short = shortResults(messages, AGAIN);
    expect([...short.keys()]).toEqual([3, 4]);
    expect(shortResults(messages.map((message, at) => short.get(at) ?? message), AGAIN).size).toBe(0);
  });

  it('takes the call right before a result where a server gives the same id twice', () => {
    const short = shortResults([asks(['call-0', 'web_page_use']), answers('call-0', 'Sent.'), asks(['call-0', 'web_fetch', '{"url":"https://example.org"}']), answers('call-0', long)], AGAIN);
    expect(short.get(3)?.content).toContain('web_fetch {"url":"https://example.org"}');
  });

  it('keeps the line short and on one line whatever the arguments hold', () => {
    const content = shortResults([asks(['c1', 'web_fetch', `{"url":"${'a'.repeat(3000)}",\n"b":1}`]), answers('c1', long)], AGAIN).get(1)?.content ?? '';
    expect(content.length).toBeLessThan(400);
    expect(content).not.toContain('\n');
  });

  it('takes the pictures of a round only where every call of it can be repeated', () => {
    const pictures = [{ kind: 'image' as const, mediaType: 'image/png', base64: 'QUJD' }];
    const shown = (name: string): ChatMessage[] => [asks(['c1', name]), answers('c1', 'Shown.'), { role: 'user', content: 'The pictures.', pictures }];
    expect(shortResults(shown('vault_look'), AGAIN).get(2)).toEqual({ role: 'user', content: '[The pictures of the tool answers above are left out to save room. Call the tool again if you need them.]' });
    expect(shortResults(shown('mcp__cam__shoot'), AGAIN).size).toBe(0);
  });

  it('touches nothing where thinking goes back that a provider ties to an unchanged history', () => {
    const thought: ChatMessage = { ...asks(['c1', 'vault_read']), replay_content: [{ type: 'thinking', thinking: 'a', signature: 's' }] };
    expect(shortResults([thought, answers('c1', long)], AGAIN).size).toBe(0);
  });
});

describe('tokensToClear', () => {
  it('is nothing up to three quarters, then a quarter at a time, so that the same amount holds for many turns', () => {
    expect([0, 7500, 7501, 10_000, 10_001].map((size) => tokensToClear(size, 10_000))).toEqual([0, 0, 2500, 2500, 5000]);
  });
});
