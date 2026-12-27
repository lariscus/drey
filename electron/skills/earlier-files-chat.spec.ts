/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugin: the Assistant's engine over the real read point */
import { describe, expect, it } from 'vitest';
import { BOUND_KEY } from '../../plugins/assistant/main/conversation-binding';
import type { AskRequest } from '../../plugins/assistant/shared/ask';
import { chatOver, type ScriptedCall } from './chat.spec-support';
import { skillsOver } from './skills.spec-support';

/** ADR-0141: what an earlier turn holds of a file is judged again, by the real read point, before it goes to a model once more. */
const HARBOUR = 'projects/harbour.md';
const LINE = 'The crane costs 4,000.';
const FOLDER = 'main/projects';

const read = (args: Record<string, unknown>, answer = `1: ${LINE}\n[${HARBOUR} \u2014 all 1 lines]`): ScriptedCall => ({ name: 'vault_read', args, answer });
const found = (...heads: string[]): ScriptedCall => ({ name: 'vault_search', args: { query: 'crane' }, answer: [`${heads.length} matching lines for "crane":`, '', ...heads.flatMap((head) => [head, `  1: ${LINE}`, ''])].join('\n') });

const TOOLS: readonly [string, ScriptedCall][] = [
  ['vault_read', read({ path: HARBOUR })],
  ['vault_read with the name of the vault', read({ path: HARBOUR, vault: 'Work' })],
  ['vault_read with the label of the vault', read({ path: `work:${HARBOUR}` })],
  ['vault_read of a PDF', read({ path: 'projects/harbour.pdf' }, `[page 1]\n${LINE}\n[projects/harbour.pdf \u2014 all 1 pages]`)],
  ['vault_search', found('README.md \u2014 Start', `${HARBOUR} \u2014 Costs`)],
  ['vault_search by a tag, over both vaults', found(`work:${HARBOUR}:12 \u2014 Costs`)],
  ['vault_list with headings', { name: 'vault_list', args: { headings: true }, answer: `2 files in Work:\nREADME.md\n${HARBOUR}\n  1: # ${LINE}` }],
  ['vault_edit', { name: 'vault_edit', args: { path: HARBOUR, edits: [{ old_text: LINE, new_text: 'Free.' }] }, answer: 'Changed.' }],
  ['tasks_list', { name: 'tasks_list', args: {}, answer: JSON.stringify({ vaultId: 'work', path: HARBOUR, line: 3, text: LINE }) }],
];
const ATTACHED: Partial<AskRequest> = { extraFiles: [{ path: HARBOUR, vaultId: 'work', body: LINE }] };

const world = () => chatOver(skillsOver({ [`work:${HARBOUR}`]: LINE, 'work:README.md': 'Start', 'work:projects/harbour.pdf': '%PDF', [`notes:${HARBOUR}`]: LINE }));

describe('what earlier turns hold of a file, at the real read point', () => {
  it.each<[string, ScriptedCall | null, Partial<AskRequest>]>([...TOOLS.map(([name, call]): [string, ScriptedCall, Partial<AskRequest>] => [name, call, {}]), ['an attachment', null, ATTACHED]])(
    '%s: once its folder is private, a connection without the right gets no further turn',
    async (_name, call, more) => {
      const { workspace, ask, model, sent } = world();
      model.call = call;
      const { chatPath } = await ask(more);
      model.call = null;
      workspace.pia = { default: 'open', folders: { [FOLDER]: 'local' } };
      await expect(ask({ chatPath })).rejects.toThrow(BOUND_KEY);
      expect(sent).toHaveLength(1);
      model.trusted = true;
      await ask({ chatPath });
      expect(sent).toHaveLength(2);
    },
  );

  it.each(TOOLS)('%s: once its folder is closed, neither text nor path is sent again, and the session does not go on', async (_name, call) => {
    const { workspace, ask, model, sent } = world();
    model.call = call;
    const { chatPath } = await ask();
    model.call = null;
    model.sessions = false;
    await ask({ chatPath });
    expect(sent[1]!.all).toContain('crane costs');
    model.sessions = true;
    await ask({ chatPath });
    expect(sent[2]!.session).toBe('s1');
    workspace.pia = { default: 'open', folders: { [FOLDER]: 'none' } };
    await ask({ chatPath });
    expect(sent[3]!.all).not.toMatch(/crane|harbour/);
    expect(sent[3]!.all).toContain('is left out here');
    expect(sent[3]!.session).toBeUndefined();
  });

  it('a call that failed for a file that is not there, a search without a hit and a file outside every vault close nothing', async () => {
    const { ask, model, sent } = world();
    let chatPath: string | null = null;
    for (const call of [read({ path: 'gone.md' }, 'Error: there is no file "gone.md" in Work.'), { name: 'vault_search', args: { query: 'x' }, answer: 'No matches for "x" in 2 files.' }, read({ path: 'C:/Users/me/list.md' })]) {
      model.call = call;
      ({ chatPath } = await ask({ chatPath }));
    }
    expect(sent.at(-1)!.session).toBe('s1');
    model.sessions = false;
    await ask({ chatPath });
    expect(sent.at(-1)!.all).not.toContain('is left out here');
  });
});
