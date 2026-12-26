import { describe, expect, it } from 'vitest';
import { externalLine, webReachText, type WebClosed } from './web-reach';

const ALL = { webSearch: true, webFetch: true, servers: false };
const NONE = { webSearch: false, webFetch: false, servers: false };

describe('webReachText: why the call has nothing of the web, and how the owner gets there', () => {
  it('is empty where the call can search', () => {
    expect(webReachText({ ready: ALL, closed: null })).toBe('');
  });

  it.each<[string, { ready: typeof ALL; closed: WebClosed | null }, string[]]>([
    ['off for this message', { ready: ALL, closed: 'button' }, ['set up, but off for this message: web search and reading web pages', 'the Web button (a globe) below the message field']],
    ['not set up', { ready: NONE, closed: 'button' }, ['not set up', '"Web search" in Settings → Assistant → Web']],
    ['no tool loop', { ready: ALL, closed: 'no-tools' }, ['runs no tools', 'Settings → Assistant → Model']],
    ['private notes were read', { ready: ALL, closed: 'private' }, ['private notes were read', 'new conversation']],
    ['private notes were read and nothing is set up', { ready: NONE, closed: 'private' }, ['private notes were read']],
    ['a comment thread or a review', { ready: ALL, closed: 'note-only' }, ["in the Assistant's chat"]],
    ['on, but only pages can be read', { ready: { ...ALL, webSearch: false }, closed: null }, ['without a search', '"Web search" in Settings']],
    ['off, and only a server is set up', { ready: { ...NONE, servers: true }, closed: 'button' }, ["the tools of the owner's MCP servers", 'Web search is not set up yet']],
  ])('%s: says so, never that Drey cannot, and gives no such detail from memory', (_case, web, says) => {
    const text = webReachText(web);
    for (const part of says) {
      expect(text).toContain(part);
    }
    expect(text).toContain('Never say that Drey cannot search the web');
    expect(text).toContain('you do not give from memory');
    // ADR-0071: a tool that is not attached is not named.
    expect(text).not.toMatch(/web_search|web_fetch|mcp__/);
  });

  it('a bound conversation is not sent to the button', () => {
    expect(webReachText({ ready: ALL, closed: 'private' })).not.toContain('globe');
  });
});

describe('externalLine', () => {
  it('with a search, what can have changed is searched also when the model feels sure; the vault comes first for what is the owner\'s', () => {
    const line = externalLine(ALL);
    expect(line).toContain('is searched, also when you feel sure of it, and never given from memory');
    expect(line).toContain('What the owner wrote, has or plans stands in the vault');
    expect(line).not.toContain('answer from the vault first when it can answer');
  });

  it('without a search it promises none', () => {
    expect(externalLine({ ...NONE, servers: true })).not.toContain('is searched');
  });
});
