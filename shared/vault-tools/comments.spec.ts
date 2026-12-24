import { describe, expect, it } from 'vitest';
import { MrsfSidecar, placesOf } from '../review';
import type { VaultCallOptions } from './types';
import { suggestSession } from './suggest';
import { ASSISTANT, harness, NOTE, REVIEWER, sidecarOf, textOf } from './comments.fixture';

/** req-403: the comment tools over a note's MRSF sidecar (ADR-0113). */
describe('vault_comments', () => {
  it('lists the open threads with id, place, quote and messages; resolved ones on request', async () => {
    const { tools } = harness();
    const open = textOf(await tools.call('vault_comments', { path: 'game.md' }, ASSISTANT));
    expect(open).toContain('Comments on game.md — 1 thread (1 resolved thread not shown — pass resolved=true to see them):');
    expect(open).toContain('[thread c1] open · line 3: "space collects the nut"');
    expect(open).toContain('  Robert (2026-11-20T10:00:00Z): Space is Pause already. Click or arrow up?');
    expect(open).not.toContain('c2');
    const all = textOf(await tools.call('vault_comments', { path: 'game.md', resolved: true }, ASSISTANT));
    expect(all).toContain('[thread c2] resolved · line 5');
  });

  it('places a thread against the open tab, and calls a vanished passage detached', async () => {
    const moved = harness({ open: `New intro.\n\n${NOTE}` });
    expect(textOf(await moved.tools.call('vault_comments', { path: 'game.md' }, ASSISTANT))).toContain('[thread c1] open · line 5');
    const gone = harness({ open: NOTE.replace('space collects the nut', 'the right button fires') });
    expect(textOf(await gone.tools.call('vault_comments', { path: 'game.md' }, ASSISTANT))).toContain(
      'open · detached — the passage is no longer in the note',
    );
  });

  it('says so for a note without comments, and refuses a file that cannot carry them', async () => {
    const { tools } = harness({ withSidecar: false });
    expect(textOf(await tools.call('vault_comments', { path: 'game.md' }, ASSISTANT))).toBe('game.md has no open comments.');
    const png = await tools.call('vault_comments', { path: 'img.png' }, ASSISTANT);
    expect(png.isError).toBe(true);
  });
});

describe('vault_comment_reply and vault_comment_resolve', () => {
  it('replies as the caller, keeps foreign fields and tells the renderer', async () => {
    const { tools, files, announced } = harness();
    const result = await tools.call('vault_comment_reply', { path: 'game.md', thread: 'c1', text: 'Space stays Pause; I added arrow up.' }, { ...ASSISTANT, author: 'Paul' });
    expect(textOf(result)).toBe('Replied in thread c1 on game.md as Paul.');
    const read = MrsfSidecar.parse(files['game.md.review.yaml']!);
    expect(read.ok && read.sidecar.comments().at(-1)).toMatchObject({ author: 'Paul', reply_to: 'c1', resolved: false });
    expect(files['game.md.review.yaml']).toContain('x_other_tool: kept');
    expect(files['game.md']).toBe(NOTE);
    expect(announced).toEqual(['notes:game.md']);
  });

  it('signs as "Assistant" for the built-in assistant by default, and accepts a reply id as the thread', async () => {
    const { tools, files } = harness();
    await tools.call('vault_comment_reply', { path: 'game.md', thread: 'c1', text: 'First.' }, ASSISTANT);
    const replyId = (MrsfSidecar.parse(files['game.md.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar.comments().at(-1)!.id;
    await tools.call('vault_comment_reply', { path: 'game.md', thread: replyId, text: 'Second.' }, ASSISTANT);
    const comments = (MrsfSidecar.parse(files['game.md.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar.comments();
    expect(comments.slice(-2).map((c) => [c.author, c.reply_to])).toEqual([
      ['Assistant', 'c1'],
      ['Assistant', 'c1'],
    ]);
  });

  it('resolves and reopens a thread', async () => {
    const { tools, files } = harness();
    expect(textOf(await tools.call('vault_comment_resolve', { path: 'game.md', thread: 'c1' }, ASSISTANT))).toBe('Thread c1 on game.md is resolved.');
    expect(files['game.md.review.yaml']).toMatch(/id: c1[\s\S]*?resolved: true/);
    await tools.call('vault_comment_resolve', { path: 'game.md', thread: 'c1', reopen: true }, ASSISTANT);
    expect(files['game.md.review.yaml']).toMatch(/id: c1[\s\S]*?resolved: false/);
  });

  it('D-283: reopening a superseded change drops its outcome; an accepted change is refused and stays as it is', async () => {
    const { tools, files } = harness();
    const change = (id: string, outcome: string): string =>
      [`  - id: ${id}`, '    author: Pia', "    timestamp: '2026-11-20T11:00:00Z'", '    text: Why.', '    type: suggestion', '    resolved: true', `    x_drey_outcome: ${outcome}`, '    line: 5', '    selected_text: Soft', '    x_drey_proposed: Quiet', ''].join('\n');
    files['game.md.review.yaml'] = `${files['game.md.review.yaml']}${change('s1', 'superseded')}${change('s2', 'accepted')}`;
    expect(textOf(await tools.call('vault_comment_resolve', { path: 'game.md', thread: 's1', reopen: true }, ASSISTANT))).toBe('Thread s1 on game.md is open again.');
    const s1 = sidecarOf(files).find('s1')!;
    expect(s1.resolved).toBe(false);
    expect(s1.x_drey_outcome).toBeUndefined();
    const before = files['game.md.review.yaml'];
    const accepted = await tools.call('vault_comment_resolve', { path: 'game.md', thread: 's2', reopen: true }, ASSISTANT);
    expect(accepted.isError).toBe(true);
    expect(files['game.md.review.yaml']).toBe(before);
  });

  it('D-283: the model reopens only its own change, never a rejected one, and never onto an open change', async () => {
    const { tools, files } = harness();
    const change = (id: string, outcome: string | null, author = 'Pia'): string =>
      [
        `  - id: ${id}`, `    author: ${author}`, "    timestamp: '2026-11-20T11:00:00Z'", '    text: Why.', '    type: suggestion',
        `    resolved: ${outcome !== null}`, ...(outcome === null ? [] : [`    x_drey_outcome: ${outcome}`]),
        '    line: 5', '    end_line: 5', '    start_column: 0', '    end_column: 4', '    selected_text: Soft', '    x_drey_proposed: Quiet', '',
      ].join('\n');
    const base = files['game.md.review.yaml']!;
    const reopen = async (thread: string): Promise<string> => textOf(await tools.call('vault_comment_resolve', { path: 'game.md', thread, reopen: true }, ASSISTANT));

    files['game.md.review.yaml'] = `${base}${change('r1', 'rejected')}${change('u1', 'superseded', 'UX review')}`;
    expect(await reopen('r1')).toContain('was rejected by the owner: it stays settled');
    expect(await reopen('u1')).toContain('is by UX review: you can open only your own changes again');

    files['game.md.review.yaml'] = `${base}${change('s1', 'superseded')}${change('s2', null)}`;
    expect(await reopen('s1')).toContain('was replaced by change s2, which is still open');
    files['game.md.review.yaml'] = `${base}${change('s1', 'superseded')}${change('x1', null, 'UX review')}`;
    const before = files['game.md.review.yaml'];
    expect(await reopen('s1')).toContain('its passage carries an open change by UX review (x1)');
    expect(files['game.md.review.yaml']).toBe(before);
  });

  it('refuses an unknown thread and an empty reply; a read-only grant (a 1:1) may still answer', async () => {
    const { tools, files } = harness();
    expect(textOf(await tools.call('vault_comment_reply', { path: 'game.md', thread: 'zz', text: 'x' }, ASSISTANT))).toContain('has no comment thread "zz"');
    expect((await tools.call('vault_comment_reply', { path: 'game.md', thread: 'c1', text: ' ' }, ASSISTANT)).isError).toBe(true);
    const worker: VaultCallOptions = { write: 'auto', grant: { who: 'ben', vaults: [] }, author: 'Ben' };
    // Owner, 2026-11-20: a comment reply writes only the sidecar, never the note — the call's reach suffices.
    expect(textOf(await tools.call('vault_comment_resolve', { path: 'game.md', thread: 'c1' }, worker))).toBe('Thread c1 on game.md is resolved.');
    expect(files['game.md']).toBe(NOTE);
    expect((await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'Mouse', new_text: 'Keys' }] }, worker)).isError).toBe(true);
  });

  it('is offered beside the reading tools even when changing notes is off', () => {
    const { tools } = harness();
    expect(tools.list({ write: 'off' }).map((t) => t.name)).toEqual([
      'vault_list',
      'vault_search',
      'vault_read',
      'vault_comments',
      'vault_comment_add',
      'vault_comment_reply',
      'vault_comment_resolve',
      'tasks_list',
    ]);
  });
});

describe('a change under a suggest session (req-404)', () => {
  const SUGGEST = (): VaultCallOptions => ({ origin: 'assistant', write: 'auto', suggest: suggestSession('Assistant') });

  it('writes no file but a suggestion, and a second edit of the same call builds on the first', async () => {
    const { tools, files, announced } = harness({ withSidecar: false });
    const options = SUGGEST();
    const first = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up arrow' }], why: 'Space is Pause already.' }, options);
    expect(textOf(first)).toContain('It is not written into the note: it waits as one change at "Game"');
    expect(files['game.md']).toBe(NOTE);
    const second = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'up arrow collects', new_text: 'up arrow fires' }], why: 'Space is Pause already.' }, options);
    expect(second.isError).not.toBe(true);
    const comments = (MrsfSidecar.parse(files['game.md.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar.comments();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ type: 'suggestion', author: 'Assistant', text: 'Space is Pause already.', selected_text: 'space collects', x_drey_proposed: 'up arrow fires' });
    expect(announced).toEqual(['notes:game.md', 'notes:game.md']);
  });

  it('leaves a new file to the ordinary path', async () => {
    const { tools, files } = harness({ withSidecar: false });
    await tools.call('vault_write', { path: 'new.md', content: '# New\n', mode: 'create' }, SUGGEST());
    expect(files['new.md']).toBe('# New\n');
    expect(files['new.md.review.yaml']).toBeUndefined();
  });
});

describe('a change and its places (req-654, req-830)', () => {
  const TRACKED = (write: VaultCallOptions['write'] = 'confirm'): VaultCallOptions => ({ origin: 'assistant', write, suggest: suggestSession('Pia') });

  it('a sentence changed in two runs of words is one place over the whole sentence (D-280)', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'Mouse moves the basket; space collects the nut.', new_text: 'Mouse or keys move the basket; up collects the nut.' }], why: 'Space is Pause; the keys reach further.' }, TRACKED());
    expect(textOf(result)).toContain('waits as one change at "Game" for the owner to accept, reject or answer in one click');
    expect(files['game.md']).toBe(NOTE);
    const comments = sidecarOf(files).comments();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ type: 'suggestion', author: 'Pia', text: 'Space is Pause; the keys reach further.' });
    expect(placesOf(comments[0]!).map((p) => [p.selected_text, p.proposed])).toEqual([
      ['Mouse moves the basket; space collects the nut.', 'Mouse or keys move the basket; up collects the nut.'],
    ]);
  });

  it('writes a diagram live, unasked, and keeps the version before it in a change record', async () => {
    const { tools, files, announced } = harness({ withSidecar: false });
    files['flow.drawio'] = '<mxfile>a</mxfile>';
    let asked = 0;
    const result = await tools.call('vault_write', { path: 'flow.drawio', mode: 'overwrite', content: '<mxfile>b</mxfile>' }, { ...TRACKED(), onChange: () => asked++ });
    expect(result.isError).not.toBe(true);
    expect(textOf(result)).toContain('the owner keeps it or restores the previous version');
    expect(files['flow.drawio']).toBe('<mxfile>b</mxfile>');
    const record = (MrsfSidecar.parse(files['flow.drawio.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar.comments()[0];
    expect(record).toMatchObject({ type: 'change', author: 'Pia', x_drey_previous: '<mxfile>a</mxfile>', resolved: false });
    expect(announced).toEqual(['notes:flow.drawio']);
    expect(asked).toBe(1);
  });

  it('with writing off, an attached diagram is asked first; a no writes nothing, a yes writes it with its record', async () => {
    const attached = { ...TRACKED('off'), files: [{ vaultId: 'notes', path: 'flow.drawio' }] };
    for (const yes of [false, true]) {
      const { tools, files, asks } = harness({ withSidecar: false, confirm: () => yes });
      files['flow.drawio'] = '<mxfile>a</mxfile>';
      const result = await tools.call('vault_write', { path: 'flow.drawio', mode: 'overwrite', content: '<mxfile>b</mxfile>' }, attached);
      expect(asks).toEqual(['flow.drawio']);
      expect(result.isError === true).toBe(!yes);
      expect(files['flow.drawio']).toBe(yes ? '<mxfile>b</mxfile>' : '<mxfile>a</mxfile>');
      expect(files['flow.drawio.review.yaml'] !== undefined).toBe(yes);
    }
  });

  it('a diagram whose change record cannot be written is still a written diagram, and the answer says what is missing', async () => {
    const { tools, files, vault } = harness({ withSidecar: false });
    files['flow.drawio'] = '<mxfile>a</mxfile>';
    vault.changeReviewSidecar = () => Promise.reject(new Error('EPERM'));
    const result = await tools.call('vault_write', { path: 'flow.drawio', mode: 'overwrite', content: '<mxfile>b</mxfile>' }, TRACKED());
    expect(result.isError).not.toBe(true);
    expect(textOf(result)).toContain('change record could not be kept');
    expect(files['flow.drawio']).toBe('<mxfile>b</mxfile>');
  });
});

describe('vault_comment_add (req-582)', () => {
  it('opens a thread at the quoted passage, signed by the caller, and leaves the note alone', async () => {
    const { tools, files, announced } = harness({ withSidecar: false });
    const result = await tools.call('vault_comment_add', { path: 'game.md', quote: 'Soft forest ambience.', text: 'Which track?' }, { ...ASSISTANT, author: 'Pia' });
    expect(result.isError).not.toBe(true);
    expect(textOf(result)).toMatch(/^Opened thread \S+ on game\.md, line 5, as Pia\. The note is unchanged\.$/);
    const read = MrsfSidecar.parse(files['game.md.review.yaml']!);
    expect(read.ok && read.sidecar.comments()).toEqual([
      expect.objectContaining({ author: 'Pia', text: 'Which track?', resolved: false, line: 5, end_line: 5, start_column: 0, end_column: 21, selected_text: 'Soft forest ambience.' }),
    ]);
    expect(files['game.md']).toBe(NOTE);
    expect(announced).toEqual(['notes:game.md']);
  });

  it('adds to an existing sidecar, keeps foreign fields, and anchors against the open tab', async () => {
    const { tools, files } = harness({ open: `New intro.\n\n${NOTE}` });
    await tools.call('vault_comment_add', { path: 'game.md', quote: 'Mouse   moves\nthe basket', text: 'Too terse.' }, ASSISTANT);
    const comments = (MrsfSidecar.parse(files['game.md.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar.comments();
    expect(comments).toHaveLength(3);
    expect(comments[2]).toMatchObject({ line: 5, selected_text: 'Mouse moves the basket', author: 'Assistant' });
    expect(files['game.md.review.yaml']).toContain('x_other_tool: kept');
  });

  it('refuses a quote that is missing or stands twice, and an empty comment', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const missing = await tools.call('vault_comment_add', { path: 'game.md', quote: 'jump', text: 'x' }, ASSISTANT);
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain('is not in the note');
    const twice = await tools.call('vault_comment_add', { path: 'game.md', quote: 'the', text: 'x' }, ASSISTANT);
    expect(textOf(twice)).toContain('stands 2 times in the note');
    expect((await tools.call('vault_comment_add', { path: 'game.md', quote: 'Soft', text: ' ' }, ASSISTANT)).isError).toBe(true);
    expect(files['game.md.review.yaml']).toBeUndefined();
  });
});

describe('req-829: a review pass signed by a profile', () => {
  it('puts its why on the suggestion it creates, signed with the profile', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const result = await tools.call(
      'vault_edit',
      { path: 'game.md', edits: [{ old_text: 'Soft forest ambience.', new_text: 'Soft forest ambience, muted by default.' }], why: 'Sound on first start surprises the player.' },
      REVIEWER('UX review'),
    );
    expect(result.isError).not.toBe(true);
    expect(files['game.md']).toBe(NOTE);
    const [suggestion] = sidecarOf(files).comments();
    expect(suggestion).toMatchObject({ type: 'suggestion', author: 'UX review', text: 'Sound on first start surprises the player.' });
  });

  it('keeps the why of its first finding when a second finding of the same pass lands', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const ux = REVIEWER('UX review');
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'Soft forest ambience.', new_text: 'Soft forest ambience, muted by default.' }], why: 'First.' }, ux);
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: '# Game', new_text: '# Nutty Express' }], why: 'Second.' }, ux);
    expect(sidecarOf(files).comments().map((c) => c.text).sort()).toEqual(['First.', 'Second.']);
  });

  it('refuses a change over another reviewer\'s open suggestion and leaves it as it was', async () => {
    const { tools, files } = harness({ withSidecar: false });
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space collects', new_text: 'up collects' }], why: 'Space is Pause.' }, REVIEWER('UX review'));
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space collects', new_text: 'click collects' }], why: 'Mouse only.' }, REVIEWER('Architecture review'));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('already carries an open suggestion by UX review');
    const comments = sidecarOf(files).comments();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ author: 'UX review', x_drey_proposed: 'up', text: 'Space is Pause.' });
  });

  it('still adds a suggestion elsewhere in the note beside the earlier pass\'s', async () => {
    const { tools, files } = harness({ withSidecar: false });
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space collects', new_text: 'up collects' }], why: 'Space is Pause.' }, REVIEWER('UX review'));
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'Silent start.' }, REVIEWER('Product review'));
    expect(result.isError).not.toBe(true);
    expect(sidecarOf(files).comments().map((c) => c.author)).toEqual(['UX review', 'Product review']);
  });

  it('never writes a file that cannot carry suggestions', async () => {
    const { tools, files } = harness({ withSidecar: false });
    files['flow.drawio'] = '<mxfile>a</mxfile>';
    const result = await tools.call('vault_edit', { path: 'flow.drawio', edits: [{ old_text: 'a', new_text: 'b' }] }, REVIEWER('UX review'));
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('a review changes nothing directly');
    expect(files['flow.drawio']).toBe('<mxfile>a</mxfile>');
  });

  it('vault_comments shows a suggestion with what it proposes, so a later pass sees it', async () => {
    const { tools } = harness({ withSidecar: false });
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space collects', new_text: 'up collects' }], why: 'Space is Pause.' }, REVIEWER('UX review'));
    const listed = textOf(await tools.call('vault_comments', { path: 'game.md' }, ASSISTANT));
    expect(listed).toMatch(/\[thread [^\]]+\] open suggestion · line 3: "space"/);
    expect(listed).toContain('  proposes: "up"');
    expect(listed).toContain('UX review (');
    expect(listed).toContain('Space is Pause.');
  });
});
