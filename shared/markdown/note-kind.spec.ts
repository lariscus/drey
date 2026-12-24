import { describe, expect, it } from 'vitest';
import { isConceptNote, kindOf } from './note-kind';

describe('kindOf — the document class a note’s frontmatter names', () => {
  it('reads the kind of a fenced note, quoted or not, with CRLF line ends', () => {
    expect(kindOf('---\nkind: concept\n---\n# A')).toBe('concept');
    expect(kindOf('---\r\ntitle: A\r\nkind: "concept"\r\n---\r\n# A')).toBe('concept');
    expect(kindOf("---\nkind: 'chat'\n---\n")).toBe('chat');
  });

  it('is null without a fence, without the key and for an empty value', () => {
    expect(kindOf('# A\n\nkind: concept\n')).toBeNull();
    expect(kindOf('---\ntitle: A\n---\n# A')).toBeNull();
    expect(kindOf('---\nkind:\n---\n# A')).toBeNull();
  });

  it('reads the top-level key only', () => {
    expect(kindOf('---\nmeta:\n  kind: concept\n---\n')).toBeNull();
  });
});

describe('isConceptNote', () => {
  it('is true for kind: concept and for nothing else', () => {
    expect(isConceptNote('---\nkind: concept\n---\n# A')).toBe(true);
    expect(isConceptNote('---\nkind: chat\n---\n# A')).toBe(false);
    expect(isConceptNote('# A')).toBe(false);
  });
});

describe('kindOf and the fence', () => {
  it('reads no kind from below an empty block, or from a fence closed inside a line', () => {
    expect(kindOf('---\n---\nkind: chat\n\n---\n')).toBeNull();
    expect(kindOf('---\nkind: chat\ntitle: a---\nbody')).toBeNull();
  });
});
