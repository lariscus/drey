import { describe, expect, it } from 'vitest';
import { GUIDE_LIST_MAX_CHARS, guideLines } from '../../shared/guides';
import { untrustedBlock } from '../../shared/llm';
import { guideMcpTools } from './guide-mcp';
import { GUIDE_TEXT_MAX_CHARS, GuideRegistry } from './guide-registry';

const guide = (id: string, text = `text of ${id}`, when = `for ${id}`) => ({ id, when, text: () => text });
function registry() {
  const log: string[] = [];
  return { log, guides: new GuideRegistry((message) => void log.push(message)) };
}
const read = (guides: GuideRegistry, args: unknown, signal?: AbortSignal) => guides.read({ argsJson: JSON.stringify(args), vaultIds: ['v1'], ...(signal === undefined ? {} : { signal }) });

describe('GuideRegistry', () => {
  it("lists the base's guides first and the others by id, whatever the order they came in", () => {
    const { guides } = registry();
    guides.register('b', guide('zebra'));
    guides.registerBase(guide('drey'));
    guides.register('a', guide('apple'));
    guides.registerBase(guide('book'));
    expect(guides.list().map(({ id }) => id)).toEqual(['drey', 'book', 'apple', 'zebra']);
  });

  it('keeps the earlier guide of an id, and refuses a wrong id or one without a line', async () => {
    const { guides, log } = registry();
    guides.register('a', guide('tags', 'first'));
    const end = guides.register('b', guide('tags', 'second'));
    end();
    for (const wrong of [guide('list'), guide('Big Id'), { id: 'quiet', when: ' ', text: () => 'x' }, { when: 'x', text: () => 'x' }]) {
      guides.register('b', wrong as never);
    }
    expect(guides.list()).toEqual([{ id: 'tags', when: 'for tags' }]);
    expect(await read(guides, { id: 'tags' })).toBe('first');
    expect(log).toHaveLength(5);
  });

  it('answers an unknown id, and a call without one, with the list; the id "list" gives it without an error', async () => {
    const { guides } = registry();
    guides.register('a', guide('tags'));
    expect(await read(guides, { id: 'colours' })).toBe('Error: there is no guide "colours". The guides:\n- tags: for tags');
    expect(await read(guides, {})).toMatch(/^Error: .*\n- tags: for tags$/);
    expect(await read(guides, { id: 'list' })).toBe('The guides:\n- tags: for tags');
  });

  it('hands on the reach and the chapter, and cuts a text that is too long', async () => {
    const { guides } = registry();
    let asked: unknown;
    guides.register('a', { id: 'book', when: 'x', text: ({ vaultIds, chapter }) => ((asked = { vaultIds, chapter }), 'x'.repeat(GUIDE_TEXT_MAX_CHARS + 5)) });
    const text = await read(guides, { id: 'book', chapter: 7 });
    expect(asked).toEqual({ vaultIds: ['v1'], chapter: '7' });
    expect(text).toMatch(new RegExp(`x\\n\\[cut after ${GUIDE_TEXT_MAX_CHARS} of ${GUIDE_TEXT_MAX_CHARS + 5} characters\\]$`));
  });

  it('closes the data block a cut goes through', async () => {
    const { guides } = registry();
    guides.register('a', guide('book', untrustedBlock('vault', 'names', 'x'.repeat(GUIDE_TEXT_MAX_CHARS))));
    expect(await read(guides, { id: 'book' })).toMatch(/x\n<\/untrusted>\n\[cut after/);
  });

  it('answers a text that is none as a failure, and rejects when the caller cancels', async () => {
    const { guides, log } = registry();
    guides.register('a', { id: 'none', when: 'x', text: () => undefined as never });
    guides.register('a', { id: 'waits', when: 'x', text: () => new Promise(() => undefined) });
    expect(await read(guides, { id: 'none' })).toMatch(/^Error: the guide "none" could not be read\./);
    const stop = new AbortController();
    const waiting = read(guides, { id: 'waits' }, stop.signal);
    stop.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(log).toHaveLength(1);
  });
});

describe('the list for a prompt', () => {
  it('stays under its limit, a line cut and the rest named', () => {
    const many = Array.from({ length: 40 }, (_, at) => ({ id: `guide-${at}`, when: `line ${at} ${'word '.repeat(60)}` }));
    const text = guideLines(many);
    expect(text.length).toBeLessThanOrEqual(GUIDE_LIST_MAX_CHARS);
    expect(text.split('\n')[0]!.length).toBeLessThanOrEqual('- guide-0: '.length + 120);
    expect(text).toMatch(/\n- more: guide_read with the id "list" names them all$/);
  });
});

describe("the guides on Drey's MCP server", () => {
  it('stand in the description of the tool as they are at each listing, and are read over the vaults programs reach', async () => {
    const { guides } = registry();
    const mcp = guideMcpTools(guides, () => ['v1', 'v2']);
    expect(mcp.tools()).toEqual([]);
    const end = guides.register('a', { ...guide('tags'), text: ({ vaultIds }) => vaultIds.join(' ') });
    expect(mcp.tools()).toMatchObject([{ name: 'guide_read', description: expect.stringMatching(/\n- tags: for tags$/) }]);
    expect(await mcp.call('guide_read', { id: 'tags' })).toEqual({ text: 'v1 v2' });
    end();
    expect(await mcp.call('guide_read', { id: 'tags' })).toMatchObject({ isError: true });
  });
});
