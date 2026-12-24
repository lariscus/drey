import { tags as t, type Tag } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';

import { codeTags } from './code-tags';
import { CODE_CLASSES, codePaletteRules, dreyFallbackStyle, dreyHighlightStyle, type CodeClass } from './editor-theme';
import { ensureFenceLanguage, highlightFence } from './preview-highlight';

/**
 * The code palette (req-361): one colour per token class, the same class
 * the same colour in every language and every place. The colours are the
 * `--code-*` tokens (their values and contrast: `shared/code-palette.spec.ts`).
 */

/** The colour a tag resolves to through the rules, as the highlighter resolves it. */
function colourOf(tag: Tag): string | null {
  const byTag = new Map<Tag, string>();
  for (const rule of codePaletteRules) {
    for (const one of rule.tag instanceof Array ? rule.tag : [rule.tag]) {
      byTag.set(one, String(rule['color']));
    }
  }
  for (const candidate of tag.set) {
    const colour = byTag.get(candidate);
    if (colour !== undefined) {
      return colour;
    }
  }
  return null;
}

const EXPECTED: Record<CodeClass, readonly Tag[]> = {
  keyword: [t.keyword, t.operatorKeyword, t.moduleKeyword, t.definitionKeyword, t.modifier, t.self],
  control: [t.controlKeyword],
  string: [t.string, t.special(t.string), t.docString, t.character, t.attributeValue, t.inserted, t.literal],
  number: [t.number, t.integer, t.float, t.unit, t.color],
  constant: [t.bool, t.null, t.atom, t.constant(t.variableName)],
  comment: [t.comment, t.lineComment, t.blockComment, t.documentMeta],
  'doc-comment': [t.docComment],
  function: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)), t.macroName],
  type: [t.typeName, t.className, t.labelName, t.definition(t.className)],
  builtin: [t.standard(t.typeName)],
  interface: [codeTags.interface],
  namespace: [t.namespace],
  attribute: [codeTags.attribute],
  variable: [t.variableName, t.name, t.definition(t.variableName), t.local(t.variableName)],
  parameter: [codeTags.parameter],
  property: [t.propertyName, t.definition(t.propertyName), t.attributeName],
  field: [codeTags.field],
  operator: [t.operator, t.arithmeticOperator, t.logicOperator, t.compareOperator, t.derefOperator, t.typeOperator, t.updateOperator],
  punctuation: [t.punctuation, t.separator, t.bracket, t.paren, t.brace, t.squareBracket, t.angleBracket],
  tag: [t.tagName, t.deleted, t.invalid],
  regex: [t.regexp, t.escape, t.meta, t.annotation],
};

describe('the code palette rules (req-361)', () => {
  it('gives every token class its own token, and every tag of a class that token', () => {
    for (const name of CODE_CLASSES) {
      for (const tag of EXPECTED[name]) {
        expect(colourOf(tag), `${name}: ${String(tag)}`).toBe(`var(--code-${name})`);
      }
    }
    const used = new Set(codePaletteRules.map((rule) => String(rule['color'])));
    expect([...used].sort()).toEqual(CODE_CLASSES.map((name) => `var(--code-${name})`).sort());
  });

  it('carries no colour of its own and formats only a comment and a doc comment', () => {
    const slanted = ['var(--code-comment)', 'var(--code-doc-comment)'];
    for (const rule of codePaletteRules) {
      const props = Object.keys(rule).filter((key) => key !== 'tag' && key !== 'color');
      expect(props, String(rule['color'])).toEqual(slanted.includes(String(rule['color'])) ? ['fontStyle'] : []);
    }
  });

  it('is part of the Drey style and of the fallback style, rule for rule', () => {
    for (const style of [dreyHighlightStyle, dreyFallbackStyle]) {
      for (const rule of codePaletteRules) {
        expect(style.specs).toContain(rule);
      }
    }
  });
});

describe('the same class has the same colour in every language (req-361)', () => {
  /** token text → the css of the span that holds it. */
  const coloursOf = (code: string, lang: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const m of highlightFence(code, lang).matchAll(/<span style="([^"]+)">([^<]+)<\/span>/g)) {
      out.set(m[2]!.replace(/&quot;/g, '"'), m[1]!);
    }
    return out;
  };
  const colour = (name: CodeClass): string => `color:var(--code-${name});`;

  it('TypeScript, Python, JSON, HTML and CSS agree', async () => {
    for (const lang of ['ts', 'python', 'json', 'html', 'css', 'java', 'rust', 'csharp', 'cs', 'c#']) {
      await expect(ensureFenceLanguage(lang), lang).resolves.toBe(true);
    }
    const ts = coloursOf('const total: number = add(1, "two"); // sum\nclass Box { size = true }\nif (total) return;', 'ts');
    expect(ts.get('if')).toBe(colour('control'));
    expect(ts.get('return')).toBe(colour('control'));
    expect(ts.get('const')).toBe(colour('keyword'));
    expect(ts.get('number')).toBe(colour('type'));
    expect(ts.get('add')).toBe(colour('function'));
    expect(ts.get('1')).toBe(colour('number'));
    expect(ts.get('"two"')).toBe(colour('string'));
    expect(ts.get('// sum')).toBe(`${colour('comment')}fontStyle:italic;`);
    expect(ts.get('Box')).toBe(colour('type'));
    expect(ts.get('size')).toBe(colour('property'));
    expect(ts.get('true')).toBe(colour('constant'));
    expect(ts.get('=')).toBe(colour('operator'));
    expect(ts.get(';')).toBe(colour('punctuation'));

    const java = coloursOf('class Foo { int count; void run() { if (count > 0) return; } }', 'java');
    expect(java.get('class')).toBe(colour('keyword'));
    expect(java.get('int')).toBe(colour('builtin'));
    expect(java.get('if')).toBe(colour('control'));

    const cs = coloursOf('[Svc]\nclass Box : IBox { int Run(Item item) { if (item.Ok) return Go(item); } }', 'csharp');
    expect(cs.get('Svc')).toBe(colour('attribute'));
    expect(cs.get('IBox')).toBe(colour('interface'));
    expect(cs.get('int')).toBe(colour('builtin'));
    expect(cs.get('if')).toBe(colour('control'));
    expect(cs.get('Ok')).toBe(colour('property'));
    expect(cs.get('Go')).toBe(colour('function'));
    expect(cs.get('item')).toBe(colour('parameter'));

    const rust = coloursOf('use std::fmt;', 'rust');
    expect(rust.get('std')).toBe(colour('namespace'));

    const py = coloursOf('def area(r):\n    return 3.14 * r  # circle\nname = "x"\nok = True', 'python');
    expect(py.get('def')).toBe(colour('keyword'));
    expect(py.get('area')).toBe(colour('function'));
    expect(py.get('3.14')).toBe(colour('number'));
    expect(py.get('"x"')).toBe(colour('string'));
    expect(py.get('# circle')).toBe(`${colour('comment')}fontStyle:italic;`);
    expect(py.get('True')).toBe(colour('constant'));

    const json = coloursOf('{"name": "x", "n": 1, "on": true, "none": null}', 'json');
    expect(json.get('"name"')).toBe(colour('property'));
    expect(json.get('"x"')).toBe(colour('string'));
    expect(json.get('1')).toBe(colour('number'));
    expect(json.get('true')).toBe(colour('constant'));
    expect(json.get('null')).toBe(colour('constant'));

    const html = coloursOf('<a href="x">t</a><!-- c -->', 'html');
    expect(html.get('a')).toBe(colour('tag'));
    expect(html.get('href')).toBe(colour('property'));
    expect(html.get('"x"')).toBe(colour('string'));
    expect(html.get('&lt;!-- c --&gt;')).toBe(`${colour('comment')}fontStyle:italic;`);

    const css = coloursOf('.box { color: #fff; width: 2px }', 'css');
    expect(css.get('color')).toBe(colour('property'));
    expect(css.get('#fff')).toBe(colour('number'));
    expect(css.get('box')).toBe(colour('type'));
  });
});
