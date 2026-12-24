/**
 * The wording helpers of the assistant panel (`tool-format.ts`): pure
 * text functions, tested without a DOM.
 */
import { describe, expect, it } from 'vitest';
import { parseTasksResult, taskFilterLabelParts } from './tool-format.js';

describe('parseTasksResult', () => {
  it('reads one record per JSON line', () => {
    const content = [
      JSON.stringify({ text: 'Write report', path: 'a.md', line: 3 }),
      '',
      JSON.stringify({ text: 'Call Anna', path: 'b.md', line: 7 }),
    ].join('\n');
    const { records, truncated } = parseTasksResult(content);
    expect(records.map((record) => record.text)).toEqual(['Write report', 'Call Anna']);
    expect(truncated).toBe(0);
  });

  it('picks up the truncation note', () => {
    const content = [
      JSON.stringify({ text: 'Write report', path: 'a.md' }),
      JSON.stringify({ truncated: 12 }),
    ].join('\n');
    expect(parseTasksResult(content).truncated).toBe(12);
  });

  it('skips lines that are not task records', () => {
    const content = ['No tasks found.', '[1, 2]', JSON.stringify({ text: 'no path' })].join('\n');
    expect(parseTasksResult(content)).toEqual({ records: [], truncated: 0 });
  });
});

describe('taskFilterLabelParts', () => {
  it('names tag, text and overdue', () => {
    expect(taskFilterLabelParts('{"tag":"#work","text":" report ","overdue":true}')).toEqual([
      '#work',
      '"report"',
      'overdue',
    ]);
  });

  it('prefers the completed-since date over the plain status', () => {
    expect(taskFilterLabelParts('{"status":"done","completedSince":"2026-10-01"}')).toEqual([
      'completed since 2026-10-01',
    ]);
    expect(taskFilterLabelParts('{"status":"done"}')).toEqual(['completed']);
  });

  it('marks included done tasks', () => {
    expect(taskFilterLabelParts('{"includeDone":true}')).toEqual(['done included']);
    expect(taskFilterLabelParts('{"status":"all"}')).toEqual(['done included']);
  });

  it('yields nothing for empty or unparseable arguments', () => {
    expect(taskFilterLabelParts('')).toEqual([]);
    expect(taskFilterLabelParts('not json')).toEqual([]);
    expect(taskFilterLabelParts('[]')).toEqual([]);
  });
});
