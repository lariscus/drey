import { describe, expect, it } from 'vitest';
import type { ChatToolEntry } from '../shared/chat-note.js';
import { commentsLeft, noteTitleOf } from './comment-count.js';

const call = (id: string, path: string, name = 'vault_comment_add'): ChatToolEntry => ({
  kind: 'call',
  id,
  name,
  arguments: JSON.stringify({ path, quote: 'q', text: 't' }),
});
const result = (id: string, content: string): ChatToolEntry => ({ kind: 'result', id, content });

describe('commentsLeft (req-582)', () => {
  it('counts the comments a turn left per note, in the order first commented, and skips failed calls', () => {
    const entries: ChatToolEntry[] = [
      call('a', 'concepts/Export concept.md'),
      result('a', 'Opened thread x on concepts/Export concept.md, line 3, as Pia. The note is unchanged.'),
      call('b', 'notes:plan.md'),
      result('b', 'Opened thread y on plan.md, line 1, as Pia. The note is unchanged.'),
      call('c', 'concepts/Export concept.md'),
      result('c', 'Error: the quote "x" is not in the note.'),
      call('d', 'concepts/Export concept.md'),
      result('d', 'Opened thread z …'),
      call('e', 'concepts/Export concept.md', 'vault_comment_reply'),
      result('e', 'Replied …'),
      call('f', 'concepts/Export concept.md'),
    ];
    expect(commentsLeft(entries)).toEqual([
      { path: 'concepts/Export concept.md', count: 2 },
      { path: 'notes:plan.md', count: 1 },
    ]);
  });

  it('reads arguments persisted as an object, and finds nothing in a turn without comments', () => {
    expect(commentsLeft([{ kind: 'call', id: 'a', name: 'vault_comment_add', arguments: { path: 'a.md' } }, result('a', 'Opened')])).toEqual([
      { path: 'a.md', count: 1 },
    ]);
    expect(commentsLeft([call('a', 'a.md', 'vault_read'), result('a', 'text')])).toEqual([]);
  });

  it('names the note by its title', () => {
    expect(noteTitleOf('concepts/Export concept.md')).toBe('Export concept');
    expect(noteTitleOf('notes:plan.md')).toBe('plan');
  });
});
