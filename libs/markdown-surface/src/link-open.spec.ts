import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { EditorState } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { linkTargetDecorations, resolveVaultLinkPath, widgetLinkHref } from './link-open';

function links(doc: string): { from: number; to: number; href: string }[] {
  const state = EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage, codeLanguages: languages })],
  });
  const set: DecorationSet = linkTargetDecorations(state, [{ from: 0, to: state.doc.length }]);
  const out: { from: number; to: number; href: string }[] = [];
  set.between(0, Number.MAX_SAFE_INTEGER, (from, to, deco) => {
    const attrs = deco.spec['attributes'] as Record<string, string>;
    out.push({ from, to, href: attrs['data-href'] });
  });
  return out;
}

describe('linkTargetDecorations', () => {
  it('marks a [label](url) link with its destination', () => {
    const [hit] = links('see [the docs](https://example.com/x) here');
    expect(hit.href).toBe('https://example.com/x');
    // spans the whole [..](..) construct
    expect('see [the docs](https://example.com/x) here'.slice(hit.from, hit.to)).toBe(
      '[the docs](https://example.com/x)',
    );
  });

  it('goes by the target of the link, never by an address in its words', () => {
    expect(links('[see https://a.example/x](notes/plan.md) and [see https://b.example/y] here').map(({ href }) => href)).toEqual(['notes/plan.md', 'https://b.example/y']);
  });

  it('marks an <autolink>', () => {
    expect(links('mail <https://drey.example> ok').map((l) => l.href)).toEqual([
      'https://drey.example',
    ]);
  });

  it('marks a bare GFM url', () => {
    expect(links('go to https://drey.example/docs now').map((l) => l.href)).toEqual([
      'https://drey.example/docs',
    ]);
  });

  it('marks a vault-relative link target', () => {
    expect(links('[notes](../notes/plan.md)').map((l) => l.href)).toEqual(['../notes/plan.md']);
  });

  it('gives the path of a target in angle brackets', () => {
    expect(links('[offer](<offers/My offer (1).docx>)').map((l) => l.href)).toEqual(['offers/My offer (1).docx']);
  });

  it('completes a bare www. and a mail address, never the target of a [link](target)', () => {
    expect(links('see www.example.com now').map((l) => l.href)).toEqual(['https://www.example.com']);
    expect(links('mail me@example.com now').map((l) => l.href)).toEqual(['mailto:me@example.com']);
    expect(links('mail <me@example.com> now').map((l) => l.href)).toEqual(['mailto:me@example.com']);
    expect(links('[x](www.example.com)').map((l) => l.href)).toEqual(['www.example.com']);
    expect(links('[r]: www.example.com').map((l) => l.href)).toEqual(['www.example.com']);
  });

  it('does not mark an image', () => {
    expect(links('![alt](pic.png)')).toEqual([]);
  });

  it('does not mark a link inside a fenced code block', () => {
    expect(links('```\n[x](https://y)\n```\n')).toEqual([]);
  });
});

describe('resolveVaultLinkPath', () => {
  it('resolves a relative path against the open note folder', () => {
    expect(resolveVaultLinkPath('daily/2026/09/2026-09-08.md', '../../notes/plan.md')).toBe(
      'daily/notes/plan.md',
    );
  });

  it('adds .md when the target has no extension', () => {
    expect(resolveVaultLinkPath('notes/index.md', 'plan')).toBe('notes/plan.md');
  });

  it('drops a #anchor / ?query suffix', () => {
    expect(resolveVaultLinkPath('notes/index.md', 'plan.md#section')).toBe('notes/plan.md');
  });

  it('returns null for a web url, an explicit scheme or a bare #anchor', () => {
    expect(resolveVaultLinkPath('a.md', 'https://example.com')).toBeNull();
    expect(resolveVaultLinkPath('a.md', 'mailto:x@y.z')).toBeNull();
    expect(resolveVaultLinkPath('a.md', '#heading')).toBeNull();
  });

  it('returns null when the path climbs above the vault root', () => {
    expect(resolveVaultLinkPath('a.md', '../../../etc/passwd')).toBeNull();
  });
});

describe('widgetLinkHref (bug-11)', () => {
  const inside = (html: string): Element => {
    const div = document.createElement('div');
    div.innerHTML = html;
    return div.querySelector('span') ?? div.firstElementChild!;
  };

  it('returns the raw href of the link a click lands in', () => {
    expect(widgetLinkHref(inside('<a href="09_adr/0052-pdf.md"><span>0052</span></a>'))).toBe(
      '09_adr/0052-pdf.md',
    );
  });

  it('is null for in-page anchors and for clicks outside a link', () => {
    expect(widgetLinkHref(inside('<a href="#fn1"><span>1</span></a>'))).toBeNull();
    expect(widgetLinkHref(inside('<p><span>text</span></p>'))).toBeNull();
    expect(widgetLinkHref(null)).toBeNull();
  });
});
