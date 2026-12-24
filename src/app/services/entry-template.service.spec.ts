import { CLASSIC_ENTRY_PATTERN } from '../../../shared/app-config';
import { entryPatternFrom } from '../../../shared/entry-compose';

/** req-527: `<templates>/entry.md` as the slash menu's Entry pattern. */
describe('entryPatternFrom', () => {
  it('drops frontmatter, CRLF and trailing whitespace', () => {
    expect(entryPatternFrom('---\r\nkind: x\r\n---\r\n\r\n### {{time}}\r\n{{content}}\r\n\r\n')).toBe(
      '### {{time}}\n{{content}}',
    );
  });

  it('keeps a file without frontmatter as it is', () => {
    expect(entryPatternFrom('## {{time}}{{title}}\n---\n{{tags}}\n')).toBe('## {{time}}{{title}}\n---\n{{tags}}');
  });

  it('falls back to the Classic block for an empty file', () => {
    expect(entryPatternFrom('\n\n')).toBe(CLASSIC_ENTRY_PATTERN);
    expect(entryPatternFrom('---\na: 1\n---\n')).toBe(CLASSIC_ENTRY_PATTERN);
  });
});

describe('entryPatternFrom and the fence', () => {
  it('keeps the pattern between an empty block and a rule', () => {
    expect(entryPatternFrom('---\n---\n## {{time}}\n\n---\n{{content}}')).toBe('## {{time}}\n\n---\n{{content}}');
  });
});
