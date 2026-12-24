import { highlightTree, tags as t, type Tag } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import { codeTags } from '../code-tags';
import { csharpLanguage } from '../csharp-language';

/**
 * The C# tokenizer (req-976): the role of every name in the sample of the owner's preview, the
 * strings and comments in their forms, and that malformed input neither throws nor loops. The roles are the tags
 * of `codeTags` and `@lezer/highlight`, named here the way the palette's rules are.
 */

const ROLE = new Map<Tag, string>([
  [t.keyword, 'keyword'], [t.controlKeyword, 'control'], [t.standard(t.typeName), 'builtin'], [t.atom, 'atom'],
  [t.self, 'self'], [t.string, 'string'], [t.character, 'char'], [t.number, 'number'], [t.comment, 'comment'],
  [t.docComment, 'doc'], [t.typeName, 'type'], [codeTags.interface, 'interface'], [t.function(t.variableName), 'method'],
  [t.propertyName, 'property'], [codeTags.field, 'field'], [codeTags.parameter, 'parameter'], [t.namespace, 'namespace'],
  [codeTags.attribute, 'attribute'], [t.operator, 'operator'], [t.punctuation, 'punct'], [t.processingInstruction, 'meta'],
  [t.variableName, 'local'],
]);

/** `text -> role` for every coloured run, in order (a repeated text keeps one entry per occurrence). */
function roles(code: string): Array<readonly [string, string]> {
  const out: Array<readonly [string, string]> = [];
  const tree = csharpLanguage.parser.parse(code);
  highlightTree(
    tree,
    {
      style: (tags) => {
        for (const tag of tags) {
          for (const sub of tag.set) {
            const role = ROLE.get(sub);
            if (role !== undefined) {
              return role;
            }
          }
        }
        return null;
      },
    },
    (from, to, role) => out.push([code.slice(from, to), role]),
  );
  return out;
}

/** The role of the first run with this text. */
function roleOf(code: string, text: string): string | undefined {
  return roles(code).find(([run]) => run === text)?.[1];
}

const SAMPLE = `using System;
using System.Collections.Generic;

namespace Library.Loans;

/// <summary>
/// Renews loans for one branch desk.
/// </summary>
[Service(Lifetime = 3)]
public sealed class LoanDesk : ILoanDesk
{
    private const int MaxRenewals = 3;
    private readonly IClock _clock;

    public LoanDesk(IClock clock, ILoanStore store)
    {
        _clock = clock;
    }

    public int OpenCount { get; private set; }

    // Renewals past the limit are refused.
    public async Task<IReadOnlyList<Loan>> RenewAsync(string member, int days)
    {
        var today = _clock.Today;
        var loans = await _store.FindAsync(member);
        if (loans is not null && days > 0)
        {
            foreach (var loan in loans)
            {
                loan.Due = loan.Due.AddDays(days);
            }
        }
        var note = new Note($"{open.Count} renewed until {today.AddDays(14):d}", true);
        return open;
    }
}
`;

describe('C# tokenizer: the names of the preview sample', () => {
  const find = (text: string, nth = 0): string | undefined =>
    roles(SAMPLE).filter(([run]) => run === text)[nth]?.[1];

  it('colours namespaces after using and namespace', () => {
    expect(find('System')).toBe('namespace');
    expect(find('Collections')).toBe('namespace');
    expect(find('Library')).toBe('namespace');
    expect(find('Loans')).toBe('namespace');
  });

  it('tells keywords, control keywords, built-in types and constants apart', () => {
    expect(find('using')).toBe('keyword');
    expect(find('sealed')).toBe('keyword');
    expect(find('foreach')).toBe('control');
    expect(find('if')).toBe('control');
    expect(find('await')).toBe('control');
    expect(find('return')).toBe('control');
    expect(find('int')).toBe('builtin');
    expect(find('string')).toBe('builtin');
    expect(find('true')).toBe('atom');
    expect(find('null')).toBe('atom');
    expect(find('var')).toBe('keyword');
  });

  it('names types, interfaces, the declared class and its constructor', () => {
    expect(find('LoanDesk', 0)).toBe('type');
    expect(find('ILoanDesk')).toBe('interface');
    expect(find('IClock')).toBe('interface');
    expect(find('LoanDesk', 1)).toBe('type');
    expect(find('Task')).toBe('type');
    expect(find('IReadOnlyList')).toBe('interface');
    expect(find('Loan')).toBe('type');
    expect(find('Note')).toBe('type');
  });

  it('names methods, properties and fields', () => {
    expect(find('RenewAsync')).toBe('method');
    expect(find('FindAsync')).toBe('method');
    expect(find('AddDays')).toBe('method');
    expect(find('Today')).toBe('property');
    expect(find('Due')).toBe('property');
    expect(find('_clock')).toBe('field');
    expect(find('_store')).toBe('field');
  });

  it('names an attribute and its parts', () => {
    expect(find('Service')).toBe('attribute');
  });

  it('names parameters at their declaration and in the body, and keeps locals plain', () => {
    expect(find('clock', 0)).toBe('parameter');
    expect(find('clock', 1)).toBe('parameter');
    expect(find('member', 0)).toBe('parameter');
    expect(find('member', 1)).toBe('parameter');
    expect(find('days', 1)).toBe('parameter');
    expect(find('today')).toBe('local');
    expect(find('loans')).toBe('local');
  });

  it('colours the doc comment, the line comment, numbers and the interpolated string with its hole', () => {
    expect(find('/// <summary>')).toBe('doc');
    expect(find('// Renewals past the limit are refused.')).toBe('comment');
    expect(find('3')).toBe('number');
    expect(find('14')).toBe('number');
    const runs = roles(SAMPLE).filter(([, role]) => role === 'string').map(([run]) => run);
    expect(runs.join('')).toContain('renewed until');
    expect(find('Count')).toBe('property');
  });
});

describe('C# tokenizer: heuristics, one at a time', () => {
  it('ends the parameters with the body of their method', () => {
    const code = 'void A(int n) { n++; }\nvoid B() { var m = n; }';
    expect(roles(code).filter(([run, role]) => run === 'n' && role === 'parameter').length).toBe(2);
    expect(roles(code).filter(([run, role]) => run === 'n' && role === 'local').length).toBe(1);
  });

  it('does not take a call for a declaration', () => {
    expect(roleOf('void M() { Go(x, y); }', 'x')).toBe('local');
    expect(roleOf('void M() { return Go(Foo bar); }', 'bar')).toBe('local');
  });

  it('colours a capitalised name before a name as a type, but not before a word of an expression', () => {
    expect(roleOf('void M() { Loan loan = null; }', 'Loan')).toBe('type');
    expect(roleOf('void M() { if (Foo is Bar) { } }', 'Foo')).toBe('local');
  });

  it('colours the types of a generic list', () => {
    expect(roleOf('Dictionary<string, List<Loan>> map;', 'Dictionary')).toBe('type');
    expect(roleOf('Dictionary<string, List<Loan>> map;', 'List')).toBe('type');
    expect(roleOf('Dictionary<string, List<Loan>> map;', 'Loan')).toBe('type');
    expect(roleOf('var x = Make<Loan>(3);', 'Make')).toBe('method');
    expect(roleOf('var x = Make<Loan>(3);', 'Loan')).toBe('type');
  });

  it('reads a less-than with spaces as an operator, not a generic list', () => {
    expect(roleOf('bool f = a < b && c > d;', 'a')).toBe('local');
    expect(roleOf('bool f = a < b && c > d;', 'b')).toBe('local');
  });

  it('reads the base list of a type header, and nothing after a ternary colon', () => {
    expect(roleOf('class A : Base, IThing, Other { }', 'Base')).toBe('type');
    expect(roleOf('class A : Base, IThing, Other { }', 'IThing')).toBe('interface');
    expect(roleOf('class A : Base, IThing, Other { }', 'Other')).toBe('type');
    expect(roleOf('var v = ok ? first : second;', 'second')).toBe('local');
  });

  it('colours the type after new, is and as, with a qualified name', () => {
    expect(roleOf('var a = new System.Text.StringBuilder();', 'System')).toBe('namespace');
    expect(roleOf('var a = new System.Text.StringBuilder();', 'StringBuilder')).toBe('type');
    expect(roleOf('if (o is not Widget) { }', 'Widget')).toBe('type');
    expect(roleOf('var w = o as Widget;', 'Widget')).toBe('type');
  });

  it('reads attributes after a closing brace, chained, and on a parameter', () => {
    expect(roleOf('[Obsolete] [Other(1)] void M() { }', 'Obsolete')).toBe('attribute');
    expect(roleOf('[Obsolete] [Other(1)] void M() { }', 'Other')).toBe('attribute');
    expect(roleOf('void M([FromBody] Order order) { }', 'FromBody')).toBe('attribute');
    expect(roleOf('var x = items[Index];', 'Index')).toBe('local');
  });

  it('colours the preprocessor line, nameof and typeof', () => {
    expect(roleOf('#region Helpers\nint x;', '#region Helpers')).toBe('meta');
    expect(roleOf('var s = nameof(Foo);', 'nameof')).toBe('keyword');
  });
});

describe('C# tokenizer: strings, comments and numbers', () => {
  it('reads plain, verbatim, interpolated and raw strings and characters', () => {
    expect(roleOf('var a = "x\\"y";', '"x\\"y"')).toBe('string');
    expect(roleOf('var a = @"c:\\dir\\""x";', '@"c:\\dir\\""x"')).toBe('string');
    expect(roleOf("var c = 'x'; var d = '\\n';", "'x'")).toBe('char');
    expect(roleOf("var c = 'x'; var d = '\\n';", "'\\n'")).toBe('char');
    expect(roleOf('var r = """\n  raw "quoted" text\n  """;\nint z;', 'z')).toBe('local');
    expect(roleOf('var r = """\n  raw "quoted" text\n  """;\nint z;', 'int')).toBe('builtin');
  });

  it('closes an interpolation hole and goes on in the string', () => {
    const code = 'var s = $"a {x + 1} b {y:N2} c"; var t = u;';
    expect(roleOf(code, 'x')).toBe('local');
    expect(roleOf(code, 'u')).toBe('local');
    expect(roles(code).filter(([, role]) => role === 'string').map(([run]) => run).join('')).toContain(':N2}');
  });

  it('reads nested interpolated strings', () => {
    expect(roleOf('var s = $"a {$"b {n}"} c"; var t = u;', 'n')).toBe('local');
    expect(roleOf('var s = $"a {$"b {n}"} c"; var t = u;', 'u')).toBe('local');
  });

  it('reads block comments across lines, and doc block comments', () => {
    expect(roleOf('/* one\ntwo */ int x;', 'int')).toBe('builtin');
    expect(roles('/** doc\n more */ int x;').some(([, role]) => role === 'doc')).toBe(true);
    expect(roleOf('/**/ int x;', 'int')).toBe('builtin');
  });

  it('reads numbers with their forms and suffixes', () => {
    for (const text of ['0xFF_FF', '0b1010', '1_000', '3.14', '1e-3', '2.5f', '10UL', '.5', '7m']) {
      expect(roleOf(`var n = ${text};`, text), text).toBe('number');
    }
  });
});

describe('C# tokenizer: malformed input', () => {
  const MALFORMED = [
    'var s = "unterminated', 'var s = $"open {hole', 'var s = $"open {a:fmt', 'var s = @"verbatim\nnever closed',
    'var r = """\nnever closed', '/* never closed', "var c = '", "var c = 'ab", '[', '[[[[', ']]]]', '<<<>>>', '(((',
    ')))', '{{{', '}}}', 'class', 'class {', 'namespace', 'using', 'new', 'x is', '@', '$', '#', '"', '$"', '@"',
    'Foo<', 'Foo<Bar', 'a ? b : ', '0x', '1e', '.', '..', '??=', 'öäü ñ', '\u0000\u0001', 'var s = $"{{{{}}}}";',
    '}'.repeat(50) + ')'.repeat(50), '"'.repeat(7), '$"'.repeat(30), '/'.repeat(5) + '*',
  ];

  it('never throws and always ends', () => {
    for (const code of MALFORMED) {
      expect(() => roles(code), JSON.stringify(code)).not.toThrow();
      expect(() => roles(`${code}\n${code}`), JSON.stringify(code)).not.toThrow();
    }
  });

  it('survives a long line and a long document', () => {
    const line = 'var x = Foo<Bar<Baz>>(a, b) + "s" + $"{c}" /* c */ // d\n';
    expect(() => roles(line.repeat(2000))).not.toThrow();
    expect(() => roles('(' .repeat(20000))).not.toThrow();
  });
});
