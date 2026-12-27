import { describe, expect, it, vi } from 'vitest';
import { createSkillDraftTool, type SkillDraftPorts } from './skill-draft-tool';

const args = (more: Record<string, unknown> = {}): string => JSON.stringify({ name: 'Reports', used_for: 'A report that is meant to be kept.', text: '## Form\n\n- One page.', ...more });
const PATH = 'templates/prompts/reports/SKILL.md';

function tool(more: Partial<SkillDraftPorts> = {}) {
  const files = new Map<string, string>();
  const ports = {
    home: { vaultId: 'notes', dir: 'templates/prompts' },
    files: async (under: string) => [...files.keys()].filter((path) => path.startsWith(`${under}/`)),
    judging: { judge: async () => null, asks: async () => false },
    landingRefusal: async () => null,
    foreign: () => [] as readonly string[],
    confirm: vi.fn(async () => true),
    write: async (path: string, content: string) => files.set(path, content),
    made: vi.fn(async () => undefined),
    ...more,
  };
  const made: string[] = [];
  return { ports, files, made, run: (json = args()) => createSkillDraftTool(ports).run(json, undefined, ({ path }) => made.push(path)) };
}

describe('the draft of a new skill', () => {
  it('is written unasked, opens, and the answer says that it is not in use', async () => {
    const { ports, files, made, run } = tool();
    expect(await run()).toContain('not in use');
    expect(files.get(PATH)).toBe('---\nname: reports\ndescription: A report that is meant to be kept.\n---\n\n# Reports\n\n## Form\n\n- One page.\n');
    expect(made).toEqual([PATH]);
    expect(ports.confirm).not.toHaveBeenCalled();
    expect(ports.made).toHaveBeenCalledWith({ vaultId: 'notes', path: PATH }, []);
  });

  it('holds a picture of the web as a link', async () => {
    const { files, run } = tool();
    await run(args({ text: '![a](https://x.example/a.png)' }));
    expect(files.get(PATH)).toContain('\n[a](https://x.example/a.png)\n');
  });

  it('is asked for after text from others, with the sources, and these stay with the draft', async () => {
    const { ports, run } = tool({ foreign: () => ['example.org'] });
    await run();
    expect(ports.confirm).toHaveBeenCalledWith(expect.objectContaining({ path: PATH, mode: 'create', foreign: ['example.org'] }), undefined);
    expect(ports.made).toHaveBeenCalledWith({ vaultId: 'notes', path: PATH }, ['example.org']);
  });

  it.each<[string, Partial<SkillDraftPorts>]>([
    ['he says no', { foreign: () => ['example.org'], confirm: async () => false }],
    ['nobody can be asked', { foreign: () => ['example.org'], confirm: () => Promise.reject(new Error('no window')) }],
    ['what was read in Private would leave it, and he says no', { judging: { judge: async () => null, asks: async () => true }, confirm: async () => false }],
    ['the folder is closed', { judging: { judge: async () => 'Error: closed', asks: async () => false } }],
    ['nobody can say what lies in the folder', { files: () => Promise.reject(new Error('not there')) }],
    ['the folder is a link to somewhere else', { landingRefusal: async () => 'Error: outside' }],
  ])('is not written when %s', async (_case, more) => {
    const { files, made, run } = tool(more);
    await run().catch(() => undefined);
    expect([files.size, made.length]).toEqual([0, 0]);
  });

  it('never replaces a skill that is there', async () => {
    const { files, run } = tool();
    files.set(PATH, 'mine');
    expect(await run()).toContain('vault_edit');
    expect(files.get(PATH)).toBe('mine');
  });

  it('takes no line that would be cut in the list', async () => {
    const { files, run } = tool();
    expect(await run(args({ used_for: 'x'.repeat(200) }))).toMatch(/^Error: `used_for` has 200 characters, and 189 fit/);
    expect(files.size).toBe(0);
  });
});
