import { CLASSIC_ENTRY_PATTERN } from './app-config';
import { sectionRecordsFor } from './section-search';
import { composeTopicEntry } from './topic-entry';

const NOW = new Date(2026, 11, 24, 14, 32);
const compose = (text: string, pattern = CLASSIC_ENTRY_PATTERN) => composeTopicEntry(text, 'garden', pattern, NOW);

describe('an entry written on a topic page', () => {
  it('is the block of a quick note with the topic at its end', () => {
    expect(compose('The gravel is here.\n')).toBe('## 14:32\nThe gravel is here.\n#garden');
  });

  it('names the topic once: a text that has it, or a part of it, stays as typed', () => {
    expect(compose('Bought #garden/tools')).toBe('## 14:32\nBought #garden/tools');
  });

  it.each([
    ['headings of its own', 'first\n\n## Costs\n12 euros\n\n### Later\n- a list'],
    ['code that was never closed', '```\nnpm start'],
    ['only code', '```\n# no heading\n```'],
  ])('is found under the topic as a whole: %s', (_what, text) => {
    const block = compose(text);
    expect(sectionRecordsFor('a.md', block).every(({ tags }) => tags.includes('garden'))).toBe(true);
    for (const line of text.split('\n')) {
      expect(block).toContain(line);
    }
  });

  it('keeps the topic where the template of the workspace has no place for it', () => {
    expect(compose('text', '### {{time}}\n{{content}}')).toBe('### 14:32\ntext\n\n#garden');
  });
});
