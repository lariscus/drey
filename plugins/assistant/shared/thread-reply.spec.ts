import { describe, expect, it } from 'vitest';
import { SEND_LEAD, sendBlock, threadBlock, type ReplyThread } from './thread-reply';

const comment: ReplyThread = {
  id: 'c1',
  quote: 'Every acorn you tap falls\nand must be caught.',
  line: 9,
  detached: false,
  messages: [
    { author: 'Pia', text: 'Too hard for the first level.' },
    { author: 'Robert', text: 'Only from level two on.\nThe first one teaches the basket.' },
  ],
};

describe('threadBlock (req-403, req-699)', () => {
  it('names the thread with id, place, passage and messages, the owner’s reply last', () => {
    expect(threadBlock('projekte/game.md', comment)).toBe(
      [
        'The thread on projekte/game.md:',
        '',
        '[thread c1] line 9: "Every acorn you tap falls and must be caught."',
        '  Pia: Too hard for the first level.',
        '  Robert: Only from level two on.',
        '    The first one teaches the basket.',
      ].join('\n'),
    );
  });

  it('says where a detached or a whole-note thread stands, and names an author it does not know', () => {
    expect(threadBlock('a.md', { id: 'c3', quote: 'space collects the nut', line: null, detached: true, messages: [{ author: '', text: 'Space is Pause.' }] })).toContain(
      '[thread c3] detached: the passage is no longer in the note: "space collects the nut"\n  unknown: Space is Pause.',
    );
    expect(threadBlock('a.md', { id: 'c4', quote: '', line: null, detached: false, messages: [] })).toContain('[thread c4] whole note');
  });

  it('names an open change of hers per place, never per section (prompt review F-3)', () => {
    const block = threadBlock('a.md', { id: 's1', quote: 'comma', line: 2, detached: false, messages: [], suggestion: { proposed: 'semicolon', insertAfter: false } });
    expect(block).toContain('Your open change to replace it with: "semicolon". A new change at this place replaces it.');
    expect(block).not.toMatch(/section/);
  });

  it('names an open change in several places place by place (req-830)', () => {
    const block = threadBlock('a.md', {
      id: 's2',
      quote: 'a timer',
      line: 5,
      detached: false,
      messages: [],
      suggestion: {
        proposed: 'a ten-minute timer',
        insertAfter: false,
        places: [
          { quote: 'a timer', proposed: 'a ten-minute timer', insertAfter: false },
          { quote: 'stage', proposed: ', persona', insertAfter: true },
        ],
      },
    });
    expect(block).toContain('Your open change has 2 places: "a timer" to replace it with: "a ten-minute timer"; "stage" to insert after it: ", persona".');
    // D-286: a call over one of its places replaces the whole change, so the model carries every place it keeps.
    expect(block).toContain('A new call that changes any of them replaces the whole change, so make that call with every place the change should keep.');
    expect(block).not.toContain('rewrites that place');
  });
});

describe('sendBlock (req-849)', () => {
  const change: ReplyThread = {
    id: 's1',
    quote: 'comma',
    line: 9,
    detached: false,
    messages: [{ author: 'Pia', text: '' }, { author: 'Robert', text: 'Semicolon only in the German export.' }],
    suggestion: { proposed: 'semicolon', insertAfter: false },
  };
  const rejected = [{ quote: 'stage', proposed: ', persona', insertAfter: true }];

  it('leads with an answer in each thread, then every thread he sent, then the rejected changes not to propose again', () => {
    const block = sendBlock('docs/concepts/csv-export.md', [change, comment], rejected);
    expect(block.startsWith(SEND_LEAD)).toBe(true);
    expect(SEND_LEAD).toContain('answer him in each of those threads, one answer in each, in that thread.');
    expect(SEND_LEAD).toContain('One call is one change: first collect every passage that changes for the same reason');
    expect(SEND_LEAD).toContain('open no other');
    // The message's own line is the program's English: his comments say the language, for the closing words too.
    expect(SEND_LEAD).toContain('Write in the language of his comments, in the threads, in the why of a change and in your closing words');
    expect(block).toContain('[thread s1] line 9: "comma"');
    expect(block).toContain('Robert: Semicolon only in the German export.');
    expect(block).toContain('[thread c1] line 9: "Every acorn you tap falls and must be caught."');
    expect(block.indexOf('[thread s1]')).toBeLessThan(block.indexOf('[thread c1]'));
    expect(block.endsWith('Changes he rejected since your last answer; do not propose them again:\n- to insert after "stage": ", persona"')).toBe(true);
  });

  it('carries no rejection part when he rejected nothing', () => {
    expect(sendBlock('a.md', [comment], [])).not.toContain('rejected since');
  });

  it('names no tool — the block rides calls with and without the comment tools', () => {
    expect(sendBlock('a.md', [change, comment], rejected)).not.toMatch(/vault_|tool/);
  });
});
