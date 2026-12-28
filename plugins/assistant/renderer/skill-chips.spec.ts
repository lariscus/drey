import { describe, expect, it } from 'vitest';
import { SkillChips } from './skill-chips';

const chip = (name: string, draft?: true) => ({ vaultId: 'v', path: `${name}/SKILL.md`, name, ...(draft === true ? { draft } : {}) });

describe('the skills on the next message', () => {
  it('a picked one goes with one message, comes back when that fails, and is there once', () => {
    const chips = new SkillChips(() => ({ id: 'a' }), () => undefined);
    chips.pick(chip('Reports'));
    chips.pick(chip('Reports'));
    const sent = chips.send(chips.all());
    expect([sent.length, chips.all().length]).toEqual([1, 0]);
    chips.giveBack(sent);
    expect(chips.all()).toEqual([chip('Reports')]);
  });

  it('takes as many as he puts there', () => {
    const chips = new SkillChips(() => ({ id: 'a' }), () => undefined);
    ['A', 'B', 'C', 'D', 'E'].forEach((name) => chips.pick(chip(name)));
    expect(chips.all()).toHaveLength(5);
  });

  it('a tried draft stays on every message of its chat, through the first one, and on no other chat', () => {
    let chat: { id: string | null; newChat?: string } = { id: null, newChat: 'n1' };
    const chips = new SkillChips(() => chat, () => undefined);
    chips.tryHere(chip('Reports', true));
    chips.send(chips.all());
    chips.landed({ id: null, newChat: 'n1' }, 'chats/one.md');
    chat = { id: 'chats/one.md' };
    expect(chips.all()).toEqual([chip('Reports', true)]);
    chat = { id: null, newChat: 'n2' };
    expect(chips.all()).toEqual([]);
  });
});
