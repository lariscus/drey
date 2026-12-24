import { describe, expect, it } from 'vitest';
import { ARGUMENT_SUMMARY_MAX, firstLine, formatArguments, hiddenWriteEntries, summarizeArguments } from './tool-text';

describe('firstLine', () => {
  it('takes the first non-blank line', () => {
    expect(firstLine('\n  \nfirst\nsecond')).toBe('first');
  });

  it('cuts a long line at 60 characters', () => {
    expect(firstLine('x'.repeat(80))).toBe(`${'x'.repeat(60)}…`);
  });
});

describe('summarizeArguments', () => {
  it('reads a JSON string as its key: value pairs', () => {
    expect(summarizeArguments('{"query":"x"}')).toBe('query: x');
    expect(summarizeArguments('{}')).toBe('');
  });

  it('lists an object as key: value pairs, cut at 60 characters', () => {
    expect(summarizeArguments({ query: 'x', limit: 5 })).toBe('query: x, limit: 5');
    expect(summarizeArguments({ query: 'y'.repeat(80) })).toHaveLength(ARGUMENT_SUMMARY_MAX);
  });

  // D-77: the model's arguments are the provider's raw JSON string; the
  // chip head used to print all of it (a vault_edit's whole edits).
  const LONG_EDIT = {
    path: 'tickets/t/0000/t-1/ticket.md',
    edits: [
      { old_text: 'To be filled in the plan phase.', new_text: '1. **Research:** ' + 'long paragraph. '.repeat(40) },
      { old_text: 'x', new_text: 'y\nz' },
    ],
  };

  it('cuts arguments that do not parse (a streamed round still in flight) hard and on one line', () => {
    const partial = `{"path":"tickets/t/0000/t-1/ticket.md","edits":[{"old_text":"a\\nb","new_text":"${'w '.repeat(200)}`;
    const head = summarizeArguments(partial);
    expect(head.length).toBeLessThanOrEqual(ARGUMENT_SUMMARY_MAX);
    expect(head).not.toContain('\n');
    expect(head.startsWith('"path":"tickets/t/0000')).toBe(true);
  });

  it('leaves the full arguments to the expanded chip', () => {
    expect(formatArguments(JSON.stringify(LONG_EDIT))).toContain('long paragraph.');
  });

  it('is empty for anything else', () => {
    expect(summarizeArguments(null)).toBe('');
    expect(summarizeArguments(7)).toBe('');
  });
});

describe('formatArguments', () => {
  it('pretty-prints a JSON string', () => {
    expect(formatArguments('{"a":1}')).toBe('{\n  "a": 1\n}');
  });

  it('keeps a string that is not JSON', () => {
    expect(formatArguments('plain')).toBe('plain');
  });

  it('pretty-prints an object', () => {
    expect(formatArguments({ a: 1 })).toBe('{\n  "a": 1\n}');
  });
});

describe('the note-writing calls: the written rows', () => {
  it('hides the write calls of a turn and their results, and nothing else', () => {
    const hidden = hiddenWriteEntries([
      { kind: 'call', id: 'r', name: 'vault_read' },
      { kind: 'result', id: 'r' },
      { kind: 'call', id: 'w', name: 'vault_edit' },
      { kind: 'result', id: 'w' },
      { kind: 'written' },
    ]);
    expect([...hidden].sort()).toEqual([2, 3]);
  });
});
