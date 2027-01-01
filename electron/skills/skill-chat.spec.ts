/* eslint-disable @typescript-eslint/no-restricted-imports -- stands in for the host with its plugin: the Assistant's engine over the real shelf */
import { describe, expect, it } from 'vitest';
import { BOUND_KEY } from '../../plugins/assistant/main/conversation-binding';
import type { AskRequest } from '../../plugins/assistant/shared/ask';
import { chatOver, type ScriptedCall } from './chat.spec-support';
import { DIR, REPORTS, skillsOver, skillText } from './skills.spec-support';

const TEXT = skillText('Reports', 'Status reports', 'Never name the harbour.');
const AT = { vaultId: 'work', path: REPORTS };
const FOLDER = `main/${DIR}/reports`;

/** What the model does where it reads the skill *Reports*. */
const READS: ScriptedCall = { name: 'owner_skill_read', args: { name: 'Reports' } };

/** A chat beside the skill *Reports*, pressed into use. */
async function chatWithSkill() {
  const world = skillsOver({ [`work:${REPORTS}`]: TEXT });
  await world.shelf.press(AT, { text: TEXT, files: [] });
  return chatOver(world);
}

/** The two ways a skill comes into a chat. */
const WAYS: readonly [string, boolean, Partial<AskRequest>][] = [
  ['read by the model', true, {}],
  ['put on the message', false, { skills: [AT] }],
];

describe('a skill in a chat, over the real shelf', () => {
  it.each(WAYS)('%s, the version in use still counts as text from others after the press', async (_way, reads, more) => {
    const { shelf, disk, ask, model, note } = await chatWithSkill();
    await shelf.noteForeign(AT, ['example.org']);
    await shelf.press(AT, { text: disk.get(`work:${REPORTS}`)!, files: [] });
    model.call = reads ? READS : null;
    const { chatPath } = await ask(more);
    expect(note(chatPath).frontmatter.readForeign).toEqual(['example.org']);
  });

  it.each(WAYS)('%s: once its folder is private, a connection without the right gets no further turn', async (_way, reads, more) => {
    const { workspace, ask, model, sent } = await chatWithSkill();
    model.call = reads ? READS : null;
    const { chatPath } = await ask(more);
    workspace.pia = { default: 'open', folders: { [FOLDER]: 'local' } };
    await expect(ask({ chatPath })).rejects.toThrow(BOUND_KEY);
    expect(sent).toHaveLength(1);
  });

  it.each(WAYS)('%s: once its folder is closed, neither text nor name is sent again, and the session does not go on', async (_way, reads, more) => {
    const { workspace, ask, model, sent } = await chatWithSkill();
    model.call = reads ? READS : null;
    const { chatPath } = await ask(more);
    model.call = null;
    model.sessions = false;
    await ask({ chatPath });
    expect(sent[1]!.all).toContain('Never name the harbour');
    model.sessions = true;
    await ask({ chatPath });
    expect(sent[2]!.session).toBe('s1');
    workspace.pia = { default: 'open', folders: { [FOLDER]: 'none' } };
    await ask({ chatPath });
    expect(sent[3]!.all).not.toMatch(/harbour|Reports/);
    expect(sent[3]!.all).toContain('a skill of the owner is left out here');
    expect(sent[3]!.session).toBeUndefined();
  });
});
