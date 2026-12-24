import { describe, expect, it } from 'vitest';
import { extractInlineTags, splitSections } from './support.js';
import { scanTasks } from './tasks.js';

const note = ['````md', '```', '# not a heading', '- [ ] not a task #inside', '```', '````', '- [ ] real'].join('\n');

describe('tasks and sections around a four-backtick block', () => {
  it('reads nothing inside it', () => {
    expect(scanTasks('a.md', note).map((t) => t.text)).toEqual(['real']);
    expect(splitSections(note).map((s) => s.heading)).toEqual(['']);
    expect(extractInlineTags(note)).toEqual([]);
  });
});
