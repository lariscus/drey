import { describe, expect, it } from 'vitest';
import { headOnDocumentKey } from './head-speaker';

const CONCEPT = { vaultId: 'v1', path: 'concepts/export.md', kind: 'text', buffer: '---\nkind: concept\n---\n# Export\n' };

describe('the panel head on a chat bound to a note (req-844)', () => {
  it('names the architect on a note open as a concept, Pia on any other', () => {
    expect(headOnDocumentKey('v1::concepts/export.md', [CONCEPT])).toBe('assistant.head.architect_on_document');
    expect(headOnDocumentKey('v1::a.md', [CONCEPT, { ...CONCEPT, path: 'a.md', buffer: '# A\n' }])).toBe('assistant.head.on_document');
  });

  it('a note that is not open, or open in another vault, stays Pia’s', () => {
    expect(headOnDocumentKey('v1::concepts/export.md', [])).toBe('assistant.head.on_document');
    expect(headOnDocumentKey('v2::concepts/export.md', [CONCEPT])).toBe('assistant.head.on_document');
  });
});
