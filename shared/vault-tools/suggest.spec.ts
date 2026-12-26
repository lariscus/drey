import { describe, expect, it } from 'vitest';
import { MrsfSidecar, placeKey, placesOf, type HeldSpan } from '../review';
import { ASSISTANT, harness, NOTE, PIA, REVIEWER, sidecarOf, textOf } from './comments.fixture';

/** req-830, D-280, D-286: a suggesting `vault_edit` or `vault_write` call as one change, and what its answer says. */
describe('req-830: one vault_edit call is one change, with its reason', () => {
  it('several edits of one call are one suggestion with its places and its why', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const result = await tools.call(
      'vault_edit',
      { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }, { old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'The keys only, and no sound.' },
      PIA(),
    );
    expect(textOf(result)).toContain('waits as one change in 2 places ("Game") for the owner to accept, reject or answer in one click');
    const comments = sidecarOf(files).comments();
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ type: 'suggestion', author: 'Pia', text: 'The keys only, and no sound.' });
    expect(placesOf(comments[0]!).map((p) => [p.selected_text, p.proposed])).toEqual([
      ['space', 'up'],
      ['Soft forest ambience', 'No sound'],
    ]);
  });

  it('suggests nothing for a note that is not UTF-8, which could never take the change', async () => {
    const { tools, files } = harness({ withSidecar: false, otherEncoding: true });
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }], why: 'Keys only.' }, PIA());
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('game.md is not UTF-8 text');
    expect(files['game.md.review.yaml']).toBeUndefined();
  });

  it('refuses a call without a why and writes nothing', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }] }, PIA());
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('Error: say why — the owner decides on a change by its reason');
    expect(files['game.md.review.yaml']).toBeUndefined();
    expect(files['game.md']).toBe(NOTE);
  });

  it('vault_write to an existing note is a change too: the tool takes the why, and is refused without one', async () => {
    // Found by the e2e run of flow b (req-654, G11): the schema had no `why`, so an overwrite could never go through.
    const { tools, files } = harness({ withSidecar: false });
    expect(tools.list(PIA()).find((tool) => tool.name === 'vault_write')?.inputSchema.properties).toHaveProperty('why');
    const overwrite = { path: 'game.md', mode: 'overwrite', content: NOTE.replace('space collects', 'up collects') };
    const refused = await tools.call('vault_write', overwrite, PIA());
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('Error: say why — the owner decides on a change by its reason');
    expect(files['game.md.review.yaml']).toBeUndefined();
    expect(files['game.md']).toBe(NOTE);
    const written = await tools.call('vault_write', { ...overwrite, why: 'Space is Pause already.' }, PIA());
    expect(textOf(written)).toContain('waits as one change');
    expect(sidecarOf(files).comments()[0]).toMatchObject({ type: 'suggestion', author: 'Pia', text: 'Space is Pause already.' });
    expect(files['game.md']).toBe(NOTE);
  });

  it('a second call with another reason is a second change; a place the model takes back goes with its change', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const pia = PIA();
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }], why: 'Keys only.' }, pia);
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'No sound.' }, pia);
    expect(sidecarOf(files).comments().map((c) => c.text)).toEqual(['Keys only.', 'No sound.']);
    const back = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'No sound.', new_text: 'Soft forest ambience.' }], why: 'Sound after all.' }, pia);
    expect(textOf(back)).toContain('nothing new waits for the owner, and 1 place of your earlier changes went with it');
    expect(sidecarOf(files).comments().map((c) => c.text)).toEqual(['Keys only.']);
  });

  it('D-286 A: her new call over her open change supersedes it whole; the answer names it and says its other places are no longer proposed', async () => {
    const { tools, files } = harness({ withSidecar: false });
    await tools.call(
      'vault_edit',
      { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }, { old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'Keys only, no sound.' },
      PIA(),
    );
    const sidecar = sidecarOf(files);
    const [change] = sidecar.comments();
    sidecar.add({ id: 'reply', author: 'Robert', timestamp: 't', text: 'Arrow up.', resolved: false, reply_to: change!.id });
    files['game.md.review.yaml'] = sidecar.toString();
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'arrow up' }], why: 'Arrow up, as you asked.' }, PIA());
    const after = sidecarOf(files).comments();
    const fresh = after.find((c) => c.id !== change!.id && c.id !== 'reply')!;
    expect(textOf(result)).toContain(
      `It is not written into the note: it waits as one change at "Game" (thread ${fresh.id}) for the owner to accept, reject or answer in one click. ` +
        `It supersedes your open change in thread ${change!.id} as a whole; the owner sees that one as superseded, with its replies. ` +
        'Its reason is kept in your new change. Its other place is no longer proposed: propose it again if you still want it.',
    );
    expect(textOf(result)).not.toContain('—');
    expect(after.map((c) => [c.id === change!.id, c.text, c.resolved, c.x_drey_outcome ?? null])).toEqual([
      [true, 'Keys only, no sound.', true, 'superseded'],
      [false, 'Arrow up.', false, null],
      [false, 'Keys only, no sound.\nArrow up, as you asked.', false, null],
    ]);
    expect(placesOf(fresh).map((p) => p.proposed)).toEqual(['arrow up']);
  });

  it("D-286 B: Pia's call over a reviewer's open change is refused, the answer says to ask the owner, and nothing is written", async () => {
    const { tools, files } = harness({ withSidecar: false });
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }], why: 'Space is Pause.' }, REVIEWER('UX review'));
    const before = files['game.md.review.yaml'];
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'enter' }], why: 'Enter it is.' }, PIA());
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'Error: that passage carries an open change by UX review ("space"). Nothing was suggested. ' +
        'Ask the owner first, in your answer or in a comment beside it, and propose there only once he agrees.',
    );
    expect(files['game.md.review.yaml']).toBe(before);
    expect(files['game.md']).toBe(NOTE);
  });

  it("D-279: the tab's positions place a reviewer's change the owner typed beside, unsaved: Pia's call over it is refused", async () => {
    const opts: { open: string; changes: Record<string, HeldSpan[]>; withSidecar: boolean } = { open: NOTE, changes: {}, withSidecar: false };
    const { tools, files } = harness(opts);
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }], why: 'Space is Pause.' }, REVIEWER('UX review'));
    const review = sidecarOf(files).comments()[0]!;
    const id = review.id;
    // Unsaved: a line above, and words right after the change; the tab carried the change down with them.
    opts.open = `New line.\n${NOTE.replace('collects the nut.', 'collects the nut at once.')}`;
    const from = opts.open.indexOf('space');
    opts.changes[id] = [{ from, to: from + 'space'.length, of: placeKey(placesOf(review)[0]!) }];
    const before = files['game.md.review.yaml'];
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'enter' }], why: 'Enter it is.' }, PIA());
    expect(textOf(result)).toContain('carries an open change by UX review ("space")');
    expect(files['game.md.review.yaml']).toBe(before);
  });

  it('a call over an open suggestion this app did not write (another tool, or by hand) is refused, and nothing is written', async () => {
    const { tools, files } = harness({ withSidecar: false });
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }], why: 'Mine.' }, REVIEWER('UX review'));
    // The same anchor, as another MRSF tool writes a suggestion: no x_drey_ fields. Signed with any name — the owner's or not.
    const { id: _id, x_drey_proposed: _p, x_drey_before: _b, x_drey_after: _a, ...anchor } = sidecarOf(files).comments()[0]!;
    const foreign = MrsfSidecar.create('game.md');
    foreign.add({ ...anchor, id: 'other-tool', author: 'Pia', text: 'Use the arrow keys.' });
    files['game.md.review.yaml'] = foreign.toString();
    const before = files['game.md.review.yaml'];
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'enter' }], why: 'Enter it is.' }, PIA());
    expect(textOf(result)).toContain('carries an open suggestion this app did not write ("space") — nothing was suggested.');
    expect(files['game.md.review.yaml']).toBe(before);
  });

  it('vault_comments says how a settled change was settled', async () => {
    const { tools } = harness({ withSidecar: false });
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }], why: 'Space is Pause.' }, PIA());
    await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'space', new_text: 'enter' }], why: 'Enter it is.' }, PIA());
    const listed = textOf(await tools.call('vault_comments', { path: 'game.md', resolved: true }, ASSISTANT));
    expect(listed).toMatch(/\[thread [^\]]+\] resolved superseded suggestion · line 3/);
    expect(listed).toMatch(/\[thread [^\]]+\] open suggestion · line 3/);
    // D-286: a superseded change proposes nothing any more, and its line says so.
    expect(listed).toContain('  no longer proposes: "up"');
    expect(listed).toContain('  proposes: "enter"');
  });

  it('vault_comments lists a change with its reason and every place', async () => {
    const { tools } = harness({ withSidecar: false });
    await tools.call(
      'vault_edit',
      { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }, { old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'Keys only, and no sound.' },
      PIA(),
    );
    const listed = textOf(await tools.call('vault_comments', { path: 'game.md' }, ASSISTANT));
    expect(listed).toMatch(/\[thread [^\]]+\] open suggestion · line 3: "space"/);
    expect(listed).toContain('proposes (2 places): line 3 "space" → "up"; line 5 "Soft forest ambience" → "No sound"');
    expect(listed).toContain('): Keys only, and no sound.');
  });

  it('D-286 B: the refusal quotes the place of the reviewer’s change the call met, not its first place', async () => {
    const { tools } = harness({ withSidecar: false });
    await tools.call(
      'vault_edit',
      { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }, { old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'Keys and sound.' },
      REVIEWER('UX review'),
    );
    const result = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'Soft forest ambience.', new_text: 'Rain.' }], why: 'Rain.' }, PIA());
    expect(textOf(result)).toContain('carries an open change by UX review ("Soft forest ambience")');
  });

  it('R4 inside one ask: the answer says her earlier change of this ask lost its place, or was taken back whole', async () => {
    const { tools, files } = harness({ withSidecar: false });
    const pia = PIA(); // one session: one ask
    await tools.call(
      'vault_edit',
      { path: 'game.md', edits: [{ old_text: 'space', new_text: 'up' }, { old_text: 'Soft forest ambience.', new_text: 'No sound.' }], why: 'Keys and sound.' },
      pia,
    );
    const first = sidecarOf(files).comments()[0]!.id;
    const shrank = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'up collects', new_text: 'arrow up collects' }], why: 'Arrow up.' }, pia);
    expect(textOf(shrank)).toContain(`Your earlier change of this ask in thread ${first} lost the place this call changed and keeps only its other place.`);
    const second = sidecarOf(files).comments().find((c) => c.id !== first)!.id;
    const gone = await tools.call('vault_edit', { path: 'game.md', edits: [{ old_text: 'arrow up collects', new_text: 'enter collects' }], why: 'Enter.' }, pia);
    expect(textOf(gone)).toContain(`Your earlier change of this ask in thread ${second} is taken back: none of it waits any more. Its reason is kept in your new change.`);
    expect(textOf(gone)).not.toContain('—');
    // req-975: the rewrite of the same words keeps the earlier reason, on its own line before the new one.
    expect(sidecarOf(files).comments().map((c) => c.text)).toEqual(['Keys and sound.', 'Arrow up.\nEnter.']);
    // The change that only lost a place keeps its own reason, and the answer does not say it was kept.
    expect(textOf(shrank)).not.toContain('Its reason is kept');
  });
});
