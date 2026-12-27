import { describe, expect, it } from 'vitest';
import type { ComposedPrompt } from '../../../packages/workspace/src/prompts';
import { promptSources, type PromptSourcePorts } from './prompt-sources';

const PROMPT = '# Summary\n> Short\n\nSummarize the mail and list what is asked of me.\n';
const layer = (path: string): ComposedPrompt => ({ id: 'owner', text: '', notices: [], sources: [{ layer: 'default', mode: 'add', path: null }, { layer: 'workspace', mode: 'add', path }] });

const ports = (foreign: readonly string[]): PromptSourcePorts => ({
  workspaces: async () => [{ active: true, sources: [{ name: 'Notes', kind: 'main', vaultId: 'n', path: 'C:\\Notes' }], foreign }],
  folders: async () => [{ vaultId: 'front', dir: 'templates/prompts' }, { vaultId: 'n', dir: 'templates/prompts' }],
  list: async (vaultId) => (vaultId === 'n' ? ['templates/prompts/mail.md', 'a.md'] : []),
  read: async () => PROMPT,
});

describe('prompt files of a marked folder', () => {
  it('count when the message holds a prompt, also with words around it', async () => {
    const marked = ports(['main/templates']);
    expect(await promptSources(marked, 'Hi. Summarize the mail and list what is asked of me. Thanks', [])).toEqual(['Notes/templates']);
    expect(await promptSources(marked, 'Summarize the mail.', [])).toEqual([]);
    expect(await promptSources(ports(['main/mails']), PROMPT, [])).toEqual([]);
  });

  it('count when a prompt layer of the project rides along', async () => {
    const layers = [layer('C:/Notes/.drey/prompts/owner.md')];
    expect(await promptSources(ports(['main']), 'Hello', layers)).toEqual(['Notes']);
    expect(await promptSources(ports([]), 'Hello', layers)).toEqual([]);
  });
});
