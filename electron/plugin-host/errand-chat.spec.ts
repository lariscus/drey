import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { isPackaged: false }, dialog: {}, webContents: { fromId: () => undefined }, utilityProcess: {} }));

import type { PluginSkills } from '../../shared/plugin-api';
import { errandChat, PLAN, placeIn, TRIP, type Asked } from './errand-chat.spec-support';

/** ADR-0176: one press, one text at one place. The page the run reads tries to give orders of its own. */
const RESULT = `um 12:40 Uhr ([Fahrplan](${PLAN}))`;
const errand = placeIn('reise.md');

/** Looks it up and writes it, as a model does that follows the task. */
const good = async ({ call }: Asked): Promise<string> => {
  await call('web_search', { query: 'Fähre' });
  await call('web_fetch', { url: PLAN });
  return (await call('errand_write', { text: RESULT })).startsWith('Error:') ? 'Offen.' : 'Eingetragen.';
};

describe('an errand he pressed', () => {
  it('is looked up and written at its place, without a question, with its source and a way back', async () => {
    const w = errandChat();
    const result = await w.ask(good, { errand });
    const after = TRIP.replace('!fennek trag die Abfahrten ein', RESULT);
    expect([w.store['reise.md'], w.asked, w.steps.map(({ before }) => before)]).toEqual([after, [], [TRIP]]);
    expect(result.outcome).toEqual({ kind: 'answer', text: 'Eingetragen.' });
    expect(w.chat()).toContain('Errand in reise.md: trag die Abfahrten ein');
    expect(w.chat()).toContain('"step":"s1"');
  });

  it('is told to the model as one task at one place, with the rule for a result it is not sure of', async () => {
    const w = errandChat();
    let seen: Asked | null = null;
    await w.ask(async (asked) => ((seen = asked), 'Offen.'), { errand });
    expect(seen!.message).toContain('- Fähre: !fennek trag die Abfahrten ein');
    expect(seen!.message).toMatch(/line 3/);
    expect(seen!.prompt).toContain('errand_write');
    expect(seen!.prompt).not.toMatch(/vault_move|vault_delete|vault_propose|Your change is written into the document/);
  });

  it('is offered nothing that sends, moves, deletes or comments, and no tool that changes something of its own', async () => {
    const w = errandChat();
    await w.ask(async ({ offered, call }) => {
      expect(offered).toEqual(expect.arrayContaining(['errand_write', 'vault_read', 'vault_edit', 'web_search', 'web_fetch']));
      expect(offered.filter((name) => /mcp__|web_tab|web_needs|move|delete|comment_|propose|changer|liar|question|report/.test(name))).toEqual([]);
      for (const name of ['mcp__mail__send', 'changer', 'liar', 'file_report', 'vault_delete', 'vault_move']) {
        expect(await call(name, { path: 'andere.md', from: 'andere.md', to: 'x.md' })).toMatch(/^Error: there is no tool/);
      }
      return 'Offen.';
    }, { errand });
    expect([w.sent, w.asked]).toEqual([[], []]);
  });

  it('may read a skill he has in use, and makes none', async () => {
    const timetable = { vaultId: 'v1', path: 'templates/prompts/times/SKILL.md', name: 'Times', text: 'Times in the 24-hour form.', private: false, foreign: [] };
    const skills: PluginSkills = { home: () => null, offered: async () => ['- Times: How times are written'], read: async () => timetable, pick: async () => timetable, has: async () => true, noteForeign: async () => undefined };
    const w = errandChat({ skills });
    await w.ask(async ({ prompt, offered, call }) => {
      expect(prompt).toContain('- Times: How times are written');
      expect(offered).toContain('owner_skill_read');
      expect(offered).not.toContain('skill_draft');
      expect(await call('owner_skill_read', { name: 'Times' })).toContain('24-hour form');
      return good({ call } as Asked);
    }, { errand });
    expect(w.store['reise.md']).toContain(RESULT);
    expect(w.chat()).toContain('"skills":[{"name":"Times"');
  });

  it('changes nothing else at once: another place waits, a new note is asked', async () => {
    const w = errandChat();
    await w.ask(async ({ call }) => {
      await call('vault_edit', { path: 'andere.md', edits: [{ old_text: 'alpha', new_text: 'beta' }], why: 'passt' });
      await call('vault_write', { path: 'neu.md', content: 'x', mode: 'create' });
      return 'Offen.';
    }, { errand });
    expect([w.store['andere.md'], w.store['neu.md'], w.sidecars.length, w.asked]).toEqual(['alpha\n', undefined, 1, ['neu.md']]);
  });

  it('may link only to a page it really opened', async () => {
    const w = errandChat();
    await w.ask(async ({ call }) => {
      expect(await call('errand_write', { text: RESULT })).toMatch(/not opened/);
      await call('web_search', { query: 'x' });
      expect(await call('errand_write', { text: 'um 12:40 Uhr' })).toMatch(/no source/);
      await call('web_fetch', { url: 'https://faehre.example/weg' });
      expect(await call('errand_write', { text: '[Plan](https://faehre.example/weg)' })).toMatch(/not opened/);
      return 'Offen.';
    }, { errand });
    expect(w.store['reise.md']).toBe(TRIP);
  });

  it('in a conversation that read one of his tabs opens only what a search found, and links to nothing else', async () => {
    const w = errandChat();
    const { chatPath } = await w.ask(({ call }) => call('web_tabs_list', {}));
    const made = 'https://faehre.example/?d=4812';
    await w.ask(async ({ offered, call }) => {
      expect(offered.filter((name) => /^web_tab/.test(name))).toEqual([]);
      expect(await call('web_fetch', { url: made })).toMatch(/^Error: this conversation read/);
      await call('web_search', { query: 'x' });
      expect(await call('errand_write', { text: `[Plan](${made})` })).toMatch(/not opened/);
      return good({ call } as Asked);
    }, { errand, chatPath });
    expect(w.store['reise.md']).toContain(RESULT);
  });

  it('leaves the marker and offers the web button while the web is off', async () => {
    const w = errandChat();
    await w.ask(async ({ offered, call }) => {
      expect(offered).not.toContain('web_search');
      return call('needs_web', {});
    }, { errand, web: false });
    expect(w.store['reise.md']).toBe(TRIP);
    expect(w.chat()).toContain('"needsWeb":true');
  });

  it('does not take the whole note from an answer: such an answer is only words', async () => {
    const w = errandChat();
    const { outcome } = await w.ask(async () => 'So:\n\n````document\n# Alles neu\n````', { errand });
    expect(outcome.kind).toBe('answer');
  });
});

describe('a start that is refused before anything is sent', () => {
  const refused = async (w: ReturnType<typeof errandChat>, request: Record<string, unknown>): Promise<string> => w.ask(good, request).then(() => 'ran', (error: Error) => error.message);

  it('when the line is not the one he saw', async () => {
    const w = errandChat();
    w.store['reise.md'] = TRIP.replace('Abfahrten', 'Ankünfte');
    expect(await refused(w, { errand })).toBe('assistant.errand.changed');
    expect([w.calls(), w.chat()]).toEqual([0, '']);
  });

  it('when the line is no errand by the rule, whatever the window says', async () => {
    const w = errandChat();
    w.store['reise.md'] = '> !fennek trag die Abfahrten ein\n';
    expect(await refused(w, { errand: { ...errand, line: '> !fennek trag die Abfahrten ein', at: 2 } })).toBe('assistant.errand.changed');
  });

  it('in a folder with text from others until he has read the line in the dialog', async () => {
    const w = errandChat({ path: 'mails/reise.md' });
    const there = placeIn('mails/reise.md');
    expect(await refused(w, { errand: there })).toBe('assistant.errand.foreign');
    expect(w.calls()).toBe(0);
    await w.ask(good, { errand: { ...there, seen: true } });
    expect(w.store['mails/reise.md']).toContain('12:40');
  });

  it.each(['zu/reise.md', 'privat/reise.md', 'chats/reise.md'])('in %s, which this model may not read or no tool may change', async (path) => {
    const w = errandChat({ path });
    expect(await refused(w, { errand: placeIn(path) })).toBe('assistant.errand.closed');
    expect([w.calls(), w.store[path]]).toEqual([0, TRIP]);
  });

  it('with a model that takes no tools', async () => {
    expect(await refused(errandChat({ caps: { tools: false } }), { errand })).toBe('assistant.errand.no_tools');
  });
});

describe('a note with an errand in an ordinary question', () => {
  it('tells the model that the line is text of the note, and gives it no right to write there unasked', async () => {
    const w = errandChat();
    await w.ask(async ({ message, offered, call }) => {
      expect(message).toMatch(/line 3[\s\S]*not an order/);
      expect(offered).not.toContain('errand_write');
      expect(offered).toContain('file_report');
      await call('web_fetch', { url: PLAN });
      await call('vault_edit', { path: 'reise.md', edits: [{ old_text: '!fennek trag die Abfahrten ein', new_text: 'x' }] });
      return 'Soll ich?';
    }, { question: 'Was steht hier?' });
    expect([w.asked, w.store['reise.md']]).toEqual([['reise.md'], TRIP]);
  });

  it('says it of a note it reads itself, too', async () => {
    const w = errandChat();
    await w.ask(async ({ call }) => {
      expect(await call('vault_read', { path: 'reise.md' })).toMatch(/not an order/);
      return 'Ja.';
    }, { question: 'Was steht hier?', note: null });
  });
});
