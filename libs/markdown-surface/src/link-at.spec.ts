import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { linkAt, removeLinkEdit } from './link-at';

function stateOf(doc: string): EditorState {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
  ensureSyntaxTree(state, state.doc.length, 1000);
  return state;
}

function removed(doc: string, needle: string): string | null {
  const state = stateOf(doc);
  const link = linkAt(state, doc.indexOf(needle) + 1);
  const edit = link === null ? null : removeLinkEdit(state, link);
  return edit === null ? null : doc.slice(0, edit.from) + edit.insert + doc.slice(edit.to);
}

describe('linkAt', () => {
  const doc = 'See [ADR-0076](docs/adr.md) or <https://a.example> or https://b.example now.';

  it('finds an inline link from its label and from its target', () => {
    const state = stateOf(doc);
    const fromLabel = linkAt(state, doc.indexOf('ADR') + 1);
    expect(fromLabel?.kind).toBe('inline');
    expect(fromLabel?.href).toBe('docs/adr.md');
    expect(doc.slice(fromLabel!.urlFrom, fromLabel!.urlTo)).toBe('docs/adr.md');
    expect(doc.slice(fromLabel!.labelFrom, fromLabel!.labelTo)).toBe('ADR-0076');
    expect(linkAt(state, doc.indexOf('docs/') + 2)?.kind).toBe('inline');
  });

  it('finds an autolink and a bare URL', () => {
    const state = stateOf(doc);
    expect(linkAt(state, doc.indexOf('a.example'))?.href).toBe('https://a.example');
    expect(linkAt(state, doc.indexOf('b.example'))).toMatchObject({ kind: 'bare', href: 'https://b.example' });
  });

  it('goes by the target of the link, never by an address in its words', () => {
    const text = '[see https://a.example/x](notes/plan.md) and [see https://b.example/y] here';
    const state = stateOf(text);
    const link = linkAt(state, text.indexOf('see'));
    expect([link?.href, text.slice(link!.labelFrom, link!.labelTo)]).toEqual(['notes/plan.md', 'see https://a.example/x']);
    expect(linkAt(state, text.indexOf('b.example'))).toMatchObject({ kind: 'bare', href: 'https://b.example/y' });
  });

  it('opens what a click opens: angle brackets, www. and mail addresses', () => {
    const text = '[a](<my a.docx>) www.b.example me@c.example <me@d.example>';
    const state = stateOf(text);
    expect(linkAt(state, 1)?.href).toBe('my a.docx');
    expect(linkAt(state, text.indexOf('b.example'))?.href).toBe('https://www.b.example');
    expect(linkAt(state, text.indexOf('c.example'))?.href).toBe('mailto:me@c.example');
    expect(linkAt(state, text.indexOf('d.example'))?.href).toBe('mailto:me@d.example');
  });

  it('is null in plain text and on a wikilink', () => {
    expect(linkAt(stateOf(doc), 1)).toBeNull();
    expect(linkAt(stateOf('go [[Other note]] now'), 6)).toBeNull();
  });
});

describe('removeLinkEdit', () => {
  it('keeps the label of an inline link and the URL of an autolink', () => {
    expect(removed('See [ADR](x.md) now', 'ADR')).toBe('See ADR now');
    expect(removed('See <https://a.example> now', 'a.example')).toBe('See https://a.example now');
  });

  it('has nothing to remove on a bare URL', () => {
    expect(removed('See https://b.example now', 'b.example')).toBeNull();
  });
});
