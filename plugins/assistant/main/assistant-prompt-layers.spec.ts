import { describe, expect, it } from 'vitest';
import { OWNER_WRITING, SENIOR_ARCHITECT } from '../../../packages/workspace/src/prompts';
import type { RegisteredWorkspace } from '../../../packages/workspace/src/registered';
import { AssistantPromptLayers } from './assistant-prompt-layers';

const WORKSPACE = { id: 'w', name: 'Drey', active: true, sources: [{ name: 'Drey', kind: 'main', path: 'E:/Notes/Drey', vaultId: 'v', exists: true }] } as unknown as RegisteredWorkspace;
const PERSONAL = 'E:/Projects/.drey/prompts';
const MAIN = 'E:/Notes/Drey/.drey/prompts';

function layers(files: Record<string, string>, opts: { personal?: string | null } = {}) {
  const ensured: string[] = [];
  const subject = new AssistantPromptLayers({
    newWorkspacesIn: async () => (opts.personal === undefined ? 'E:/Projects' : opts.personal),
    workspaces: async () => [WORKSPACE],
    files: { read: async (path) => files[path] ?? null },
    ensure: async (path) => void ensured.push(path),
    log: () => undefined,
  });
  return { subject, ensured };
}

describe('AssistantPromptLayers, the Default prompts card (req-847)', () => {
  it('names the layers of each default and the active workspace; no line where nothing was replaced', async () => {
    const { subject } = layers({ [`${PERSONAL}/owner-writing.md`]: 'Mine.', [`${MAIN}/owner-writing.md`]: 'Ours.' });
    const states = await subject.states();
    expect(states.map((state) => state.id)).toEqual([OWNER_WRITING.id, 'plain-writing', SENIOR_ARCHITECT.id]);
    expect(states[0]).toMatchObject({
      layers: [
        { layer: 'personal', mode: 'add' },
        { layer: 'workspace', mode: 'add' },
      ],
      workspace: 'Drey',
      changed: null,
    });
    expect(states[2]).toMatchObject({ layers: [], changed: null, version: SENIOR_ARCHITECT.version, shippedText: SENIOR_ARCHITECT.text });
  });

  it('a replacement of an older version carries the owner’s text and the version it replaced; a current one does not', async () => {
    const old = `---\nmode: replace\ndrey-prompt-version: 1\n---\nMy architect.\n`;
    const current = `---\nmode: replace\ndrey-prompt-version: ${SENIOR_ARCHITECT.version}\n---\nMy architect.\n`;
    const stale = (await layers({ [`${PERSONAL}/senior-architect.md`]: old }).subject.states())[2]!;
    expect(stale.changed).toEqual({ path: `${PERSONAL}/senior-architect.md`, replaced: 1, text: 'My architect.' });
    const fresh = (await layers({ [`${PERSONAL}/senior-architect.md`]: current }).subject.states())[2]!;
    expect(fresh.changed).toBeNull();
  });

  it('Open opens the last layer that took part, else the personal layer file, made when missing', async () => {
    const withWorkspace = layers({ [`${MAIN}/owner-writing.md`]: 'Ours.' });
    expect(await withWorkspace.subject.openPath(OWNER_WRITING.id)).toBe(`${MAIN}/owner-writing.md`);
    const none = layers({});
    expect(await none.subject.openPath(SENIOR_ARCHITECT.id)).toBe(`${PERSONAL}/senior-architect.md`);
    expect(none.ensured).toEqual([`${PERSONAL}/senior-architect.md`]);
    expect(await layers({}, { personal: null }).subject.openPath(OWNER_WRITING.id)).toBe(`${MAIN}/owner-writing.md`);
    expect(await none.subject.openPath('unknown')).toBeNull();
  });
});
